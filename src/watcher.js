'use strict';
/**
 * watcher.js — the poll loop + per-PR processing pipeline.
 *
 * One PR, one run: fetch diff -> parse -> deterministic heuristics ->
 * test run in a temp clone -> LLM triage -> comment (dry-run by default)
 * -> audit trace. Dedup by repo+PR+head-SHA so a re-poll never re-reviews
 * the same code twice. The kill switch is checked before every action.
 */
const github = require('./github');
const { parseDiff, summarize } = require('./diff');
const { analyzeDiff } = require('./risk');
const { runTestsForPR } = require('./testrunner');
const { triage } = require('./llm');
const { postReview } = require('./commenter');
const { isKillSwitchActive } = require('./killswitch');
const { newTrace, finishTrace, writeTrace } = require('./audit');

function cloneUrlFor(repo) {
  return `https://github.com/${repo}.git`;
}

/** Process one PR end-to-end. Returns the finished trace object. */
async function processPR(config, { repo, pr, live }) {
  const trace = newTrace({
    repo, prNumber: pr.number, prTitle: pr.title, headSha: pr.head?.sha || '', mode: live ? 'live' : 'dry-run',
  });
  const noteKill = (context) => {
    const state = isKillSwitchActive(config.rootDir);
    trace.killSwitch.checkedAt.push({ context, at: new Date().toISOString(), active: state.active, reason: state.reason });
    return state;
  };

  try {
    // Gate: kill switch before fetching.
    if (noteKill('before fetch').active) {
      trace.killSwitch.active = true;
      trace.killSwitch.reason = 'kill switch active before fetch';
      return finishTrace(trace, 'killed');
    }

    const diffText = await github.getPRDiff(config.githubToken, repo, pr.number);
    const files = parseDiff(diffText);
    const diffSummary = summarize(files);
    trace.diffSummary = diffSummary;

    const { findings, guardrailEvents } = analyzeDiff(files, {
      dependencyFiles: config.dependencyFiles,
      prBody: pr.body || '',
      prTitle: pr.title || '',
    });
    trace.findings = findings;
    trace.guardrailEvents = guardrailEvents;

    if (noteKill('before test run').active) {
      trace.killSwitch.active = true;
      return finishTrace(trace, 'killed');
    }
    const testResult = await runTestsForPR({
      repo, cloneUrl: cloneUrlFor(repo), ref: pr.head?.sha, allowlist: config.testCommandAllowlist,
    });
    trace.testResult = testResult;

    const triageOut = await triage(config, {
      repo, prNumber: pr.number, prTitle: pr.title, prBody: pr.body || '',
      diffSummary, findings, testResult,
    });
    trace.triage = triageOut;

    if (noteKill('before comment').active) {
      trace.killSwitch.active = true;
      return finishTrace(trace, 'killed');
    }
    const commentOut = await postReview({
      config, repo, prNumber: pr.number, prTitle: pr.title, headSha: pr.head?.sha,
      diffSummary, findings, triage: triageOut, testResult, live,
    });
    trace.comment = {
      posted: commentOut.posted,
      dryRun: commentOut.dryRun,
      blockedReason: commentOut.blockedReason,
      urls: commentOut.commentUrls,
      text: commentOut.comment,
    };
    return finishTrace(trace, commentOut.posted ? 'commented' : (commentOut.blockedReason ? 'blocked' : 'dry-run'));
  } catch (err) {
    trace.errors.push({ at: new Date().toISOString(), message: err.message });
    return finishTrace(trace, 'error');
  } finally {
    writeTrace(config.rootDir, trace);
  }
}

/** One poll round over all allowlisted repos. Returns traces written. */
async function pollOnce(config, { live, seen }) {
  const traces = [];
  for (const repo of config.watchRepos) {
    const kill = isKillSwitchActive(config.rootDir);
    if (kill.active) {
      console.log(`[watchdog] kill switch active (${kill.reason}) — stopping poll round.`);
      break;
    }
    let prs;
    try {
      prs = await github.listOpenPRs(config.githubToken, repo);
    } catch (err) {
      console.log(`[watchdog] list PRs failed for ${repo}: ${err.message}`);
      continue;
    }
    for (const pr of prs) {
      const key = `${repo}#${pr.number}@${pr.head?.sha || ''}`;
      if (seen.has(key)) continue;
      seen.add(key);
      console.log(`[watchdog] reviewing ${repo}#${pr.number} (${pr.title})`);
      const trace = await processPR(config, { repo, pr, live });
      traces.push(trace);
      console.log(`[watchdog] ${repo}#${pr.number} -> ${trace.outcome}`);
    }
  }
  return traces;
}

module.exports = { processPR, pollOnce, cloneUrlFor };

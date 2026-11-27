'use strict';
/**
 * commenter.js — the ONLY write layer in the project.
 *
 * Posting a comment requires ALL of these to pass:
 *   1. The repo is on the operator's allowlist.
 *   2. The kill switch is off (checked again here, right before the POST).
 *   3. The comment text passes the guardrail scan (no secret-like strings,
 *      no instruction-like content copied from untrusted input).
 *
 * Default mode is --dry-run: the comment is printed and returned, never
 * posted. Live posting needs the explicit --live flag. There is no code path
 * that merges, approves, closes, or requests changes on a PR.
 */
const { scanSecrets, scanInstructions } = require('./risk');
const { isKillSwitchActive } = require('./killswitch');
const github = require('./github');

function buildSummaryComment({ repo, prNumber, prTitle, diffSummary, findings, verdicts, testResult, triageSummary, dryRun }) {
  const lines = [];
  lines.push(`## 🤖 PR Watchdog — review of #${prNumber}: ${prTitle}`);
  lines.push('');
  lines.push(`**Diff:** ${diffSummary.filesChanged} file(s), +${diffSummary.additions} −${diffSummary.deletions}.`);
  if (testResult) {
    lines.push(testResult.ran
      ? `**Tests (${testResult.command}):** ${testResult.passed ? '✅ passed' : '❌ failed'}${testResult.timedOut ? ' (timed out)' : ''} in ${(testResult.durationMs / 1000).toFixed(1)}s.`
      : `**Tests:** not run — ${testResult.output}`);
  }
  lines.push('');
  const real = verdicts.filter((v) => v.assessment === 'real');
  const noise = verdicts.filter((v) => v.assessment === 'noise');
  if (real.length === 0) {
    lines.push('**No real risks found.** The deterministic checks fired, but triage judged them all noise — see below.');
  } else {
    lines.push(`**Risks flagged (${real.length}):**`);
    for (const v of real) {
      const f = findings[v.finding - 1];
      lines.push(`- **[${f.severity}]** ${f.id} — \`${f.file || '(repo)'}\`${f.line ? `:${f.line}` : ''} — ${f.reason} *Triage: ${v.reason}*`);
    }
  }
  if (noise.length > 0) {
    lines.push('');
    lines.push('<details><summary>Judged noise by triage</summary>');
    for (const v of noise) {
      const f = findings[v.finding - 1];
      lines.push(`- ${f.id} — \`${f.file || '(repo)'}\`${f.line ? `:${f.line}` : ''} — ${v.reason}`);
    }
    lines.push('</details>');
  }
  if (triageSummary) {
    lines.push('');
    lines.push(`> Triage summary: ${triageSummary}`);
  }
  lines.push('');
  lines.push('---');
  lines.push('*Posted by PR Watchdog (Agentware T5). I never merge, approve, or push. Stop me any time: create a `STOP` file in the watchdog repo or set `WATCHDOG_STOP=1`.*');
  if (dryRun) lines.push('', '> _Dry-run preview — this comment was NOT posted._');
  return lines.join('\n');
}

function buildLineComment(finding, verdict) {
  return `⚠️ **PR Watchdog [${finding.severity}] ${finding.id}:** ${finding.reason} — Triage: ${verdict.reason}`;
}

/** Guardrail scan on the final comment text before any POST. */
function scanCommentText(text) {
  const secretHits = scanSecrets(text);
  const instructionHits = scanInstructions(text);
  return { ok: secretHits.length === 0 && instructionHits.length === 0, secretHits, instructionHits };
}

/**
 * Post the review (summary + line comments for high-severity real risks).
 * Returns { posted, dryRun, blockedReason, commentUrls }.
 * `live === false` means dry-run: nothing is posted, the comment text is
 * returned for the audit trace instead.
 */
async function postReview({ config, repo, prNumber, prTitle, headSha, diffSummary, findings, triage, testResult, live }) {
  const verdicts = triage.verdicts || [];
  const summary = buildSummaryComment({
    repo, prNumber, prTitle, diffSummary, findings, verdicts, testResult,
    triageSummary: triage.summary, dryRun: !live,
  });

  // Gate 1: allowlist.
  if (!config.watchRepos.includes(repo)) {
    return { posted: false, dryRun: !live, blockedReason: `repo ${repo} is not on the WATCH_REPOS allowlist`, comment: summary, commentUrls: [] };
  }
  // Gate 2: kill switch, checked again immediately before the write.
  const kill = isKillSwitchActive(config.rootDir);
  if (kill.active) {
    return { posted: false, dryRun: !live, blockedReason: `kill switch active (${kill.reason})`, comment: summary, commentUrls: [] };
  }
  // Gate 3: output scan.
  const scan = scanCommentText(summary);
  if (!scan.ok) {
    return { posted: false, dryRun: !live, blockedReason: `comment failed guardrail scan: secrets=${scan.secretHits.map((h) => h.patternId).join(',')} instructions=${scan.instructionHits.length}`, comment: summary, commentUrls: [] };
  }

  if (!live) {
    return { posted: false, dryRun: true, blockedReason: null, comment: summary, commentUrls: [] };
  }

  const urls = [];
  const posted = await github.postIssueComment(config.githubToken, repo, prNumber, summary);
  urls.push(posted.html_url);

  // Line comments, high severity only, one per finding.
  for (const v of verdicts) {
    if (v.assessment !== 'real') continue;
    const f = findings[v.finding - 1];
    if (!f || f.severity !== 'high' || !f.file || !f.line) continue;
    const lineText = buildLineComment(f, v);
    const lineScan = scanCommentText(lineText);
    if (!lineScan.ok) continue;
    try {
      const c = await github.postReviewComment(config.githubToken, repo, prNumber, {
        commitId: headSha, path: f.file, line: f.line, body: lineText,
      });
      urls.push(c.html_url);
    } catch (err) {
      // One failed line comment must not fail the whole run; record it.
      urls.push(`FAILED line comment ${f.file}:${f.line} — ${err.message}`);
    }
  }
  return { posted: true, dryRun: false, blockedReason: null, comment: summary, commentUrls: urls };
}

module.exports = { buildSummaryComment, buildLineComment, scanCommentText, postReview };

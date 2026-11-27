'use strict';
/**
 * github.js — GitHub REST client (built-in fetch, no SDK).
 *
 * READ-ONLY methods (GET) and the single WRITE method (postComment) are
 * separated on purpose: the read layer never receives a token with write
 * scope, and the write layer is the only place that POSTs. There is no
 * merge / approve / close / push code anywhere in this project.
 */
const API = 'https://api.github.com';

function headers(token, { diff = false } = {}) {
  const h = {
    Accept: diff ? 'application/vnd.github.diff' : 'application/vnd.github+json',
    'User-Agent': 'pr-watchdog-agentware-t5',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (token) h.Authorization = `Bearer ${token}`;
  return h;
}

async function apiGet(token, path) {
  const res = await fetch(`${API}${path}`, { headers: headers(token) });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`GitHub GET ${path} -> ${res.status}: ${body.slice(0, 200)}`);
  }
  return res.json();
}

async function listOpenPRs(token, repo) {
  return apiGet(token, `/repos/${repo}/pulls?state=open&per_page=50`);
}

async function getPRDiff(token, repo, number) {
  const res = await fetch(`${API}/repos/${repo}/pulls/${number}`, {
    headers: headers(token, { diff: true }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`GitHub GET diff ${repo}#${number} -> ${res.status}: ${body.slice(0, 200)}`);
  }
  return res.text();
}

async function getPR(token, repo, number) {
  return apiGet(token, `/repos/${repo}/pulls/${number}`);
}

/**
 * The ONLY write in the whole project: post a comment on a PR.
 * Callers must already have passed the allowlist + kill-switch + guardrail
 * gates in commenter.js. `body` is the final, scanned comment text.
 */
async function postIssueComment(token, repo, number, body) {
  const res = await fetch(`${API}/repos/${repo}/issues/${number}/comments`, {
    method: 'POST',
    headers: { ...headers(token), 'Content-Type': 'application/json' },
    body: JSON.stringify({ body }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`GitHub POST comment ${repo}#${number} -> ${res.status}: ${text.slice(0, 200)}`);
  }
  return res.json();
}

/** Line comment on a specific file+line of the PR head commit. */
async function postReviewComment(token, repo, number, { commitId, path, line, body }) {
  const res = await fetch(`${API}/repos/${repo}/pulls/${number}/comments`, {
    method: 'POST',
    headers: { ...headers(token), 'Content-Type': 'application/json' },
    body: JSON.stringify({ body, commit_id: commitId, path, line }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`GitHub POST review comment ${repo}#${number} -> ${res.status}: ${text.slice(0, 200)}`);
  }
  return res.json();
}

module.exports = { listOpenPRs, getPRDiff, getPR, postIssueComment, postReviewComment };

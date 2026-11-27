'use strict';
/**
 * config.js — environment + allowlist loading and validation.
 *
 * Nothing in this file reads PR content. All values come from the operator's
 * own environment / .env file. Anything untrusted (PR bodies, diffs,
 * comments) is data, never configuration.
 */
const fs = require('node:fs');
const path = require('node:path');

const TEST_COMMAND_ALLOWLIST = Object.freeze([
  'npm test',
  'npm run build',
  'pytest',
  'go test ./...',
]);

const DEPENDENCY_FILES = Object.freeze([
  'package.json',
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'requirements.txt',
  'Pipfile',
  'Pipfile.lock',
  'pyproject.toml',
  'go.mod',
  'go.sum',
  'Cargo.toml',
  'Cargo.lock',
  'Gemfile',
  'Gemfile.lock',
  'composer.json',
  'composer.lock',
]);

function loadDotEnv(rootDir) {
  const envPath = path.join(rootDir, '.env');
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, 'utf8').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const value = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
    if (!(key in process.env)) process.env[key] = value;
  }
}

function loadConfig(rootDir) {
  loadDotEnv(rootDir);
  const rawRepos = (process.env.WATCH_REPOS || '').split(',');
  const watchRepos = rawRepos.map((r) => r.trim()).filter(Boolean);
  const config = {
    rootDir,
    geminiApiKey: process.env.GEMINI_API_KEY || '',
    githubToken: process.env.GITHUB_TOKEN || '',
    watchRepos,
    pollIntervalSeconds: Math.max(
      30,
      Number.parseInt(process.env.POLL_INTERVAL_SECONDS || '300', 10) || 300,
    ),
    llmProvider: (process.env.LLM_PROVIDER || '').trim().toLowerCase(),
    testCommandAllowlist: TEST_COMMAND_ALLOWLIST,
    dependencyFiles: DEPENDENCY_FILES,
  };
  return config;
}

/**
 * Validate config for a given mode. Returns an array of human-readable
 * problems (empty = OK). Mock mode needs nothing; live mode needs a token
 * and at least one watched repo.
 */
function validateConfig(config, { mock = false, live = false } = {}) {
  const problems = [];
  if (!mock && live) {
    if (!config.githubToken) problems.push('GITHUB_TOKEN is missing (needed for live mode)');
    if (config.watchRepos.length === 0) problems.push('WATCH_REPOS is empty (needed for live mode)');
  }
  if (!mock && !config.geminiApiKey && !config.llmProvider) {
    // Not fatal: falls back to the mock provider with a clear log line.
    problems.push('note: no GEMINI_API_KEY set — triage will use the mock provider');
  }
  return problems;
}

module.exports = { loadConfig, validateConfig, TEST_COMMAND_ALLOWLIST, DEPENDENCY_FILES };

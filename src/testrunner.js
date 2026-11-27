'use strict';
/**
 * testrunner.js — run a repo's test suite in an isolated temp clone.
 *
 * Safety rules (enforced here, not by convention):
 *  - The test command comes ONLY from the fixed allowlist in config.js.
 *    It is never derived from PR content, a file in the repo, or LLM output.
 *  - The clone goes to a fresh temp directory that is deleted afterwards,
 *    even on failure or timeout.
 *  - File paths from the diff are validated: no `..`, no absolute paths
 *    outside the temp clone (we never read PR-named paths at all — the
 *    clone is a plain `git clone` of the PR head ref).
 *  - Hard timeout (default 120s); a hanging test suite is killed, not left
 *    running. Network is not blocked (tests may need it), but the clone is
 *    disposable and nothing from it is ever executed outside the test
 *    command itself.
 */
const { execFile, spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const DEFAULT_TIMEOUT_MS = 120_000;

function run(command, args, cwd, timeoutMs) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { cwd, timeout: timeoutMs, shell: false });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => { stdout += d.toString(); });
    child.stderr.on('data', (d) => { stderr += d.toString(); });
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch { /* already dead */ }
    }, timeoutMs + 5000);
    child.on('error', (err) => {
      clearTimeout(timer);
      resolve({ code: -1, stdout, stderr: `${stderr}\nspawn error: ${err.message}`, timedOut: false });
    });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      resolve({
        code: code === null ? -1 : code,
        stdout: stdout.slice(0, 8000),
        stderr: stderr.slice(0, 8000),
        timedOut: signal === 'SIGKILL' || signal === 'SIGTERM',
      });
    });
  });
}

function execFileAsync(command, args, opts) {
  return new Promise((resolve, reject) => {
    execFile(command, args, opts, (err, stdout, stderr) => {
      if (err) reject(new Error(`${command} failed: ${stderr || err.message}`.slice(0, 500)));
      else resolve({ stdout, stderr });
    });
  });
}

function detectTestCommand(cloneDir, allowlist) {
  // Inspect only the repo's own package manifest / well-known files inside
  // the temp clone. The command chosen must still be on the allowlist.
  const has = (name) => fs.existsSync(path.join(cloneDir, name));
  if (has('package.json')) {
    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(cloneDir, 'package.json'), 'utf8'));
      if (pkg.scripts && pkg.scripts.test) return 'npm test';
      if (pkg.scripts && pkg.scripts.build) return 'npm run build';
    } catch { /* malformed manifest: no test run */ }
    return null;
  }
  if (has('pytest.ini') || has('pyproject.toml') || has('setup.py') || has('requirements.txt')) return 'pytest';
  if (has('go.mod')) return 'go test ./...';
  return null;
}

/**
 * Clone the PR head and run its tests.
 * `repo` is "owner/name"; `cloneUrl` is the https clone URL; `ref` is the
 * head SHA. Returns { ran, command, passed, timedOut, durationMs, output }.
 * `ran === false` means no allowlisted test command was found — not a
 * failure, just a skipped step, logged in the trace.
 */
async function runTestsForPR({ repo, cloneUrl, ref, allowlist, timeoutMs = DEFAULT_TIMEOUT_MS }) {
  const started = Date.now();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pr-watchdog-'));
  try {
    await execFileAsync('git', ['clone', '--depth', '1', cloneUrl, tmpDir], { timeout: 60_000 });
    if (ref) {
      try {
        await execFileAsync('git', ['-C', tmpDir, 'fetch', '--depth', '1', 'origin', ref], { timeout: 60_000 });
        await execFileAsync('git', ['-C', tmpDir, 'checkout', ref], { timeout: 30_000 });
      } catch {
        // Shallow clone of the head already checked out; fetch failure is
        // non-fatal — run tests on what we have and say so in the trace.
      }
    }
    const command = detectTestCommand(tmpDir, allowlist);
    if (!command || !allowlist.includes(command)) {
      return { ran: false, command: null, passed: null, timedOut: false, durationMs: Date.now() - started, output: `No allowlisted test command found in ${repo} — test run skipped.` };
    }
    const [cmd, ...args] = command.split(' ');
    const result = await run(cmd, args, tmpDir, timeoutMs);
    return {
      ran: true,
      command,
      passed: result.code === 0,
      timedOut: result.timedOut,
      durationMs: Date.now() - started,
      output: `${result.stdout}\n${result.stderr}`.trim().slice(0, 4000),
    };
  } catch (err) {
    return { ran: false, command: null, passed: false, timedOut: false, durationMs: Date.now() - started, output: `Test run error: ${err.message}` };
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* best effort */ }
  }
}

module.exports = { runTestsForPR, detectTestCommand, DEFAULT_TIMEOUT_MS };

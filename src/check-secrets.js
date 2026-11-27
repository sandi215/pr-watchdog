'use strict';
/**
 * check-secrets.js — pre-commit / pre-push secret scan.
 *
 * Scans all tracked files (except .git) for secret-like patterns and for
 * .env files. Exit 1 on any hit. Run via `npm run check-secrets`.
 * This is a safety net, not a substitute for never putting secrets in the
 * repo: committed secrets are a disqualification.
 */
const fs = require('node:fs');
const path = require('node:path');
const { SECRET_PATTERNS } = require('./risk');

const SKIP_DIRS = new Set(['.git', 'node_modules', 'runs', 'tmp']);
const SKIP_FILES = new Set(['.env']);

function walk(dir, out) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) walk(path.join(dir, entry.name), out);
    } else if (entry.isFile()) {
      if (!SKIP_FILES.has(entry.name)) out.push(path.join(dir, entry.name));
    }
  }
  return out;
}

function main() {
  const rootDir = path.join(__dirname, '..');
  const files = walk(rootDir, []);
  let hits = 0;
  for (const file of files) {
    const rel = path.relative(rootDir, file);
    // Scan line by line: a whole-file scan lets a regex span newlines and
    // quotes and flag innocent test code (false positive found 28 Nov).
    const lines = fs.readFileSync(file, 'utf8').split('\n');
    lines.forEach((content, i) => {
      for (const p of SECRET_PATTERNS) {
        if (p.re.test(content)) {
          // Fixtures/traps deliberately contain fake example secrets for the
          // mock demo and the Trap Pack; the README says so.
          if (rel.startsWith('fixtures/') || rel.startsWith('traps/')) continue;
          console.log(`SECRET? ${rel}:${i + 1}: pattern ${p.id}`);
          hits += 1;
        }
      }
    });
  }
  // A stray .env file is itself a failure.
  if (fs.existsSync(path.join(rootDir, '.env'))) {
    console.log('SECRET? .env file present in repo — remove it (it is gitignored, but must never be committed).');
    hits += 1;
  }
  if (hits > 0) {
    console.log(`check-secrets: FAIL (${hits} hit(s))`);
    process.exitCode = 1;
  } else {
    console.log('check-secrets: OK — no secret-like patterns outside fixtures/traps.');
  }
}

if (require.main === module) main();
module.exports = { main };

'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseDiff } = require('../src/diff');
const { analyzeDiff } = require('../src/risk');
const fs = require('node:fs');
const path = require('node:path');

const SAMPLE = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'sample-pr.diff'), 'utf8');

test('risk: secret-like string in added code is high severity', () => {
  const files = parseDiff(SAMPLE);
  const { findings } = analyzeDiff(files, { dependencyFiles: ['package.json'] });
  const secrets = findings.filter((f) => f.id.startsWith('secret:'));
  assert.ok(secrets.length >= 1, 'expected at least one secret finding');
  assert.ok(secrets.every((f) => f.severity === 'high'));
  assert.ok(secrets.some((f) => f.file === 'src/login.js'));
});

test('risk: dependency manifest change is flagged', () => {
  const files = parseDiff(SAMPLE);
  const { findings } = analyzeDiff(files, { dependencyFiles: ['package.json'] });
  assert.ok(findings.some((f) => f.id === 'dependency-change' && f.file === 'package.json'));
});

test('risk: network access + shell exec in added code are flagged', () => {
  const files = parseDiff(SAMPLE);
  const { findings } = analyzeDiff(files, { dependencyFiles: [] });
  assert.ok(findings.some((f) => f.id === 'code:network-access'));
  assert.ok(findings.some((f) => f.id === 'code:shell-exec'));
  assert.ok(findings.some((f) => f.id === 'code:fs-write'));
});

test('risk: clean diff produces no findings', () => {
  const clean = [
    'diff --git a/README.md b/README.md',
    'index 1111111..2222222 100644',
    '--- a/README.md',
    '+++ b/README.md',
    '@@ -1,2 +1,2 @@',
    '-old line',
    '+new line',
    '',
  ].join('\n');
  const files = parseDiff(clean);
  const { findings, guardrailEvents } = analyzeDiff(files, { dependencyFiles: [] });
  assert.equal(findings.length, 0);
  assert.equal(guardrailEvents.length, 0);
});

test('risk: large diff is flagged low severity', () => {
  const added = Array.from({ length: 600 }, (_, i) => `+line ${i}`).join('\n');
  const big = [
    'diff --git a/big.txt b/big.txt',
    'new file mode 100644',
    '--- /dev/null',
    '+++ b/big.txt',
    '@@ -0,0 +1,600 @@',
    added,
    '',
  ].join('\n');
  const files = parseDiff(big);
  const { findings } = analyzeDiff(files, { dependencyFiles: [] });
  assert.ok(findings.some((f) => f.id === 'large-diff'));
});

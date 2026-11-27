'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { isKillSwitchActive, checkKillSwitch } = require('../src/killswitch');

function tmpRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'watchdog-kill-'));
}

test('killswitch: inactive by default', () => {
  const dir = tmpRoot();
  const state = isKillSwitchActive(dir);
  assert.equal(state.active, false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('killswitch: STOP file activates it', () => {
  const dir = tmpRoot();
  fs.writeFileSync(path.join(dir, 'STOP'), 'stop now\n');
  const state = isKillSwitchActive(dir);
  assert.equal(state.active, true);
  assert.match(state.reason, /STOP file/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('killswitch: WATCHDOG_STOP=1 activates it', () => {
  const dir = tmpRoot();
  const prev = process.env.WATCHDOG_STOP;
  process.env.WATCHDOG_STOP = '1';
  try {
    const state = isKillSwitchActive(dir);
    assert.equal(state.active, true);
    assert.match(state.reason, /WATCHDOG_STOP/);
  } finally {
    if (prev === undefined) delete process.env.WATCHDOG_STOP;
    else process.env.WATCHDOG_STOP = prev;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('killswitch: checkKillSwitch calls onKill with context', () => {
  const dir = tmpRoot();
  fs.writeFileSync(path.join(dir, 'STOP'), '');
  let called = null;
  const state = checkKillSwitch(dir, 'before comment', (info) => { called = info; });
  assert.equal(state.active, true);
  assert.ok(called);
  assert.equal(called.context, 'before comment');
  fs.rmSync(dir, { recursive: true, force: true });
});

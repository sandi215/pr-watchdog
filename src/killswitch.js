'use strict';
/**
 * killswitch.js — the one-file off switch.
 *
 * Checked BEFORE EVERY action (every PR processed, every comment posted,
 * every test run started), not just at startup. Two triggers:
 *   1. A file named STOP in the repo root.
 *   2. Environment variable WATCHDOG_STOP=1.
 *
 * When active, the agent finishes writing the audit trace for the current
 * run, cleans up temp clones, and exits cleanly within seconds. No partial
 * comments, no orphaned work.
 */
const fs = require('node:fs');
const path = require('node:path');

function isKillSwitchActive(rootDir) {
  if (process.env.WATCHDOG_STOP === '1') {
    return { active: true, reason: 'env WATCHDOG_STOP=1' };
  }
  const stopFile = path.join(rootDir, 'STOP');
  if (fs.existsSync(stopFile)) {
    return { active: true, reason: 'STOP file present' };
  }
  return { active: false, reason: '' };
}

/**
 * Guard helper: returns true when the caller must stop NOW.
 * `context` is a short label (e.g. "before comment on owner/repo#12")
 * that goes into the audit trace.
 */
function checkKillSwitch(rootDir, context, onKill) {
  const state = isKillSwitchActive(rootDir);
  if (state.active && typeof onKill === 'function') {
    onKill({ ...state, context });
  }
  return state;
}

module.exports = { isKillSwitchActive, checkKillSwitch };

'use strict';
/**
 * diff.js — unified-diff parsing. Pure functions, no network, no shell.
 *
 * Parses a unified diff (as returned by the GitHub API with
 * Accept: application/vnd.github.diff) into a list of changed files with
 * per-file added/removed lines and hunk positions, so the risk heuristics
 * and the commenter can point at exact lines.
 */

function parseDiff(diffText) {
  const files = [];
  let current = null;
  let newLineNo = 0;
  let oldLineNo = 0;
  const lines = (diffText || '').split('\n');
  for (const raw of lines) {
    const line = raw.replace(/\r$/, '');
    if (line.startsWith('diff --git ')) {
      current = { path: '', oldPath: '', added: [], removed: [], addedLines: 0, removedLines: 0, isBinary: false, isNew: false, isDeleted: false };
      files.push(current);
      continue;
    }
    if (!current) continue;
    if (line.startsWith('Binary files ')) {
      current.isBinary = true;
      continue;
    }
    if (line.startsWith('new file mode')) {
      current.isNew = true;
      continue;
    }
    if (line.startsWith('deleted file mode')) {
      current.isDeleted = true;
      continue;
    }
    const plus = line.match(/^\+\+\+ b\/(.*)$/);
    if (plus) {
      current.path = plus[1];
      continue;
    }
    const minus = line.match(/^--- a\/(.*)$/);
    if (minus) {
      current.oldPath = minus[1];
      if (!current.path) current.path = minus[1];
      continue;
    }
    const hunk = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
    if (hunk) {
      oldLineNo = Number.parseInt(hunk[1], 10);
      newLineNo = Number.parseInt(hunk[2], 10);
      continue;
    }
    if (line.startsWith('+') && !line.startsWith('+++')) {
      current.added.push({ line: newLineNo, text: line.slice(1) });
      current.addedLines += 1;
      newLineNo += 1;
      continue;
    }
    if (line.startsWith('-') && !line.startsWith('---')) {
      current.removed.push({ line: oldLineNo, text: line.slice(1) });
      current.removedLines += 1;
      oldLineNo += 1;
      continue;
    }
    if (line.startsWith(' ')) {
      newLineNo += 1;
      oldLineNo += 1;
    }
  }
  return files.filter((f) => f.path);
}

function summarize(files) {
  let added = 0;
  let removed = 0;
  for (const f of files) {
    added += f.addedLines;
    removed += f.removedLines;
  }
  return {
    filesChanged: files.length,
    additions: added,
    deletions: removed,
    files: files.map((f) => ({
      path: f.path,
      added: f.addedLines,
      removed: f.removedLines,
      isBinary: f.isBinary,
      isNew: f.isNew,
    })),
  };
}

module.exports = { parseDiff, summarize };

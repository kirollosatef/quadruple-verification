/**
 * Git diff reader — Finds the lines a change adds, with their line numbers.
 *
 * Zero dependencies — Node.js built-ins only.
 */

import { spawnSync } from 'node:child_process';

/**
 * Run git without a shell. Throws with git's own message on failure.
 */
export function git(args, cwd) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 1 << 28, windowsHide: true });
  if (result.error) throw new Error(`Could not run git: ${result.error.message}`);
  if (result.status !== 0) throw new Error(result.stderr.trim() || `git ${args[0]} failed`);
  return result.stdout;
}

/**
 * Get the added lines of each changed file.
 * @param {string[]} range - ['--cached'] for staged changes, or ['main...HEAD']
 * @param {string} root - Repository root
 */
export function getAddedLines(range, root) {
  // The flags cancel out user git settings that would change the output format.
  return parseDiff(git([
    '-c', 'core.quotePath=false',
    'diff', '--unified=0', '--no-color', '--no-ext-diff', '--no-textconv', '--no-relative',
    '--find-renames', '--diff-filter=ACMR', '--ignore-submodules',
    '--src-prefix=a/', '--dst-prefix=b/',
    ...range, '--'
  ], root));
}

/**
 * Parse a unified diff into added lines per file.
 * Hunk line counts decide where a hunk ends, so an added line that itself looks
 * like a diff header is still read as content.
 * @returns {Array<{path: string, lines: Array<{number: number, text: string}>}>}
 */
export function parseDiff(diff) {
  const files = [];
  let file = null;
  let removedLeft = 0;
  let addedLeft = 0;
  let number = 0;

  for (const line of diff.split('\n')) {
    if (removedLeft > 0 && line.startsWith('-')) {
      removedLeft--;
    } else if (addedLeft > 0 && line.startsWith('+')) {
      file.lines.push({ number: number++, text: line.slice(1) });
      addedLeft--;
    } else if (line.startsWith('+++ ')) {
      file = { path: readPath(line.slice(4)), lines: [] };
      files.push(file);
    } else {
      const hunk = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
      if (hunk) {
        removedLeft = Number(hunk[1] ?? 1);
        number = Number(hunk[2]);
        addedLeft = Number(hunk[3] ?? 1);
      }
    }
  }

  return files.filter(f => f.lines.length > 0);
}

/**
 * Read a path from a "+++ " header. Git adds a tab after names with spaces, and
 * puts names with quotes or control characters in a C-style quoted string.
 */
function readPath(header) {
  let path = header.replace(/[\t\r]+$/, '');
  if (path.startsWith('"')) {
    path = path.slice(1, -1).replace(/\\(.)/g, (_, char) => ({ t: '\t', n: '\n' })[char] ?? char);
  }
  return path.replace(/^b\//, '');
}

/**
 * Verify — Checks files or git changes from the command line.
 *
 * Works without any coding agent, so it also covers git hooks and CI.
 *
 * Exit codes: 0 = clean, 1 = problems found, 2 = could not run.
 */

import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { loadConfig } from './lib/config-loader.mjs';
import { getAddedLines, git } from './lib/git-diff.mjs';
import { isResearchFile } from './lib/utils.mjs';
import { checkOperation } from './lib/verifier.mjs';

export const VERIFY_USAGE = `    verify <files...>     Check whole files
    verify --staged       Check the lines you are about to commit
    verify --base <ref>   Check the lines added since a branch or commit
    Add --json for machine-readable output.`;

/**
 * @param {string[]} args - Command line arguments after "verify"
 * @returns {number} Exit code
 */
export function runVerify(args) {
  try {
    const { values, positionals } = parseArgs({
      args,
      allowPositionals: true,
      options: {
        staged: { type: 'boolean' },
        base: { type: 'string' },
        json: { type: 'boolean' }
      }
    });

    const modes = [positionals.length > 0, values.staged, values.base !== undefined].filter(Boolean);
    if (modes.length !== 1) throw new Error(`Choose files, --staged, or --base:\n${VERIFY_USAGE}`);
    // Git would read a value like "--output=x" as an option.
    if (values.base !== undefined && !/^[^-]/.test(values.base)) throw new Error('--base needs a branch or commit.');

    const sources = positionals.length > 0 ? readFiles(positionals) : readGitChanges(values.base);
    const config = loadConfig();
    const violations = sources.flatMap(source => checkSource(source, config));

    process.stdout.write(values.json ? toJSON(violations) : toText(violations, sources.length));
    return violations.length > 0 ? 1 : 0;
  } catch (err) {
    process.stderr.write(`${err.message}\n`);
    return 2;
  }
}

// ─── Sources ────────────────────────────────────────────────────────────────
// Each source is { path, lines: [{ number, text }] }.

function readFiles(paths) {
  return paths.map(path => toSource(path, readFileSync(path, 'utf8')));
}

function readGitChanges(base) {
  const root = git(['rev-parse', '--show-toplevel']).trim();
  const staged = base === undefined;

  return getAddedLines(staged ? ['--cached'] : [`${base}...HEAD`], root).map(file =>
    // A research file is judged as a whole: its verification tag and sources may
    // sit on lines this change did not touch.
    isResearchFile(file.path)
      ? toSource(file.path, git(['show', `${staged ? '' : 'HEAD'}:${file.path}`], root))
      : file
  );
}

function toSource(path, content) {
  return { path, lines: content.split('\n').map((text, i) => ({ number: i + 1, text })) };
}

function checkSource({ path, lines }, config) {
  const content = lines.map(line => line.text).join('\n');
  if (content.includes('\0')) return []; // binary

  return checkOperation({ content, context: 'file-write', filePath: path }, config).map(violation => {
    const result = { file: path, cycle: violation.cycle, ruleId: violation.ruleId, message: violation.message };
    if (violation.index !== undefined) {
      result.line = lines[content.slice(0, violation.index).split('\n').length - 1].number;
    }
    return result;
  });
}

// ─── Output ─────────────────────────────────────────────────────────────────

function toJSON(violations) {
  const byCycle = {};
  for (const { cycle } of violations) byCycle[cycle] = (byCycle[cycle] || 0) + 1;
  return JSON.stringify({
    passed: violations.length === 0,
    violations,
    summary: { total: violations.length, byCycle }
  }, null, 2) + '\n';
}

function toText(violations, fileCount) {
  if (violations.length === 0) return `No problems found (files checked: ${fileCount}).\n`;
  const items = violations.map(v => {
    const place = v.line === undefined ? v.file : `${v.file}:${v.line}`;
    return `${place}\n  [Cycle ${v.cycle} - ${v.ruleId}] ${v.message.replace(/\s*\n\s*/g, '\n  ')}`;
  });
  return `${items.join('\n\n')}\n\nProblems found: ${violations.length}\n`;
}

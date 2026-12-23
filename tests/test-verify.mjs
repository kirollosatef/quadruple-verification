/**
 * Command line verify tests — real files and a real git repository.
 */

import { describe, it, beforeEach, afterEach } from 'node:test';
import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseDiff } from '../scripts/lib/git-diff.mjs';
import { checkOperation } from '../scripts/lib/verifier.mjs';

const CLI = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'cli.mjs');

describe('verify command', () => {
  let repo;

  beforeEach(() => {
    repo = mkdtempSync(join(tmpdir(), 'qv-verify-'));
    git('init', '-q', '-b', 'main');
    write('README.md', '# Project\n');
    commit();
  });

  afterEach(() => rmSync(repo, { recursive: true, force: true }));

  function git(...args) {
    const identity = ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false'];
    const result = spawnSync('git', [...identity, ...args], { cwd: repo, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
  }

  function write(path, content) {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), content);
  }

  function commit() {
    git('add', '-A');
    git('commit', '-q', '-m', 'change');
  }

  function verify(args, cwd = repo) {
    return spawnSync(process.execPath, [CLI, 'verify', ...args], {
      cwd,
      encoding: 'utf8',
      env: { ...process.env, HOME: repo, USERPROFILE: repo }
    });
  }

  it('reports the file and line of a problem in a whole file', () => {
    write('app.py', 'import os\n\nresult = eval(data)\n');
    const result = verify(['app.py']);
    assert.equal(result.status, 1);
    assert.match(result.stdout, /app\.py:3\n {2}\[Cycle 2 - no-eval\]/);
  });

  it('exits 0 for clean files', () => {
    write('app.py', 'x = 1\n');
    const result = verify(['app.py']);
    assert.equal(result.status, 0);
    assert.match(result.stdout, /No problems found/);
  });

  it('checks only staged lines, with their real line numbers', () => {
    write('old.py', 'a = eval(x)\nb = 1\n');
    commit();
    write('old.py', 'a = eval(x)\nb = 1\nc = 2\nos.system(cmd)\n');
    git('add', '-A');
    write('unstaged.py', 'eval(x)\n');

    const result = verify(['--staged', '--json']);
    assert.equal(result.status, 1);
    const report = JSON.parse(result.stdout);
    assert.deepEqual(report.violations.map(v => [v.file, v.line, v.ruleId]), [['old.py', 4, 'no-os-system']]);
    assert.deepEqual(report.summary, { total: 1, byCycle: { 2: 1 } });
    assert.equal(report.passed, false);
  });

  it('works from a subfolder and with spaces and non-English names', () => {
    write('sub/my café.py', 'eval(x)\n');
    git('add', '-A');
    const result = verify(['--staged', '--json'], join(repo, 'sub'));
    assert.equal(JSON.parse(result.stdout).violations[0].file, 'sub/my café.py');
  });

  it('checks lines added since a base branch', () => {
    git('switch', '-q', '-c', 'feature');
    write('new.js', 'el.innerHTML = text;\n');
    commit();
    const result = verify(['--base', 'main', '--json']);
    assert.equal(result.status, 1);
    assert.equal(JSON.parse(result.stdout).violations[0].ruleId, 'no-innerhtml');
  });

  it('judges a research file as a whole', () => {
    const body = '<!-- VERIFIED -->\n\nGrowth was 45% [Source](https://example.com).\n';
    write('research/a.md', body);
    commit();
    write('research/a.md', `${body}Costs fell 10% [Source](https://example.com).\n`);
    git('add', '-A');
    assert.equal(verify(['--staged']).status, 0);
  });

  it('uses the project config', () => {
    write('.quadruple-verification.json', '{"disabledRules":["no-eval"]}');
    write('app.py', 'eval(x)\n');
    assert.equal(verify(['app.py']).status, 0);
  });

  it('exits 2 when it cannot run', () => {
    for (const args of [[], ['missing.py'], ['--base', 'no-such-branch'], ['--base=--output=x'], ['--staged', 'README.md']]) {
      assert.equal(verify(args).status, 2, args.join(' '));
    }
  });
});

describe('parseDiff', () => {
  it('reads added lines that look like diff headers as content', () => {
    const files = parseDiff('--- a/x.txt\n+++ b/x.txt\n@@ -1 +1,2 @@\n--- old\n+++ b/fake.py\n+eval(x)\n');
    assert.deepEqual(files, [
      { path: 'x.txt', lines: [{ number: 1, text: '++ b/fake.py' }, { number: 2, text: 'eval(x)' }] }
    ]);
  });

  it('handles several hunks and files without a final newline', () => {
    const files = parseDiff([
      '+++ b/a.js', '@@ -0,0 +1 @@', '+one', '\\ No newline at end of file',
      '@@ -5,2 +6 @@', '-x', '-y', '+two',
      '+++ b/b.js', '@@ -0,0 +1 @@', '+three', ''
    ].join('\n'));
    assert.deepEqual(files.map(f => [f.path, f.lines.map(l => l.number)]), [['a.js', [1, 6]], ['b.js', [1]]]);
  });
});

describe('checkOperation', () => {
  const operation = { content: '# FIXME\neval(x)', context: 'file-write', filePath: 'a.py' };
  const cycles = config => checkOperation(operation, config).map(v => v.cycle);

  it('respects the cycle on/off switches', () => {
    assert.deepEqual(cycles({}), [1, 2]);
    assert.deepEqual(cycles({ cycle1: { enabled: false } }), [2]);
    assert.deepEqual(cycles({ cycle2: { enabled: false } }), [1]);
  });
});

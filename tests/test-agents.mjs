/**
 * Agent adapter tests — the payloads below were captured from Codex CLI 0.180.0
 * and Copilot CLI 1.0.129, with paths shortened.
 */

import { describe, it, beforeEach, afterEach } from 'node:test';
import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readOperations } from '../scripts/lib/operations.mjs';
import { getReviewPrompt } from '../scripts/lib/review-prompt.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const readJSON = path => JSON.parse(readFileSync(join(ROOT, path), 'utf8'));

const patch = line => `*** Begin Patch\n*** Add File: ok.js\n+const a = 1;\n*** Update File: src/app.py\n@@\n-old = eval(x)\n+${line}\n*** End Patch\n`;

describe('readOperations', () => {
  it('reads every file in a patch, and only its added lines', () => {
    const expected = [
      { context: 'file-write', content: 'const a = 1;', filePath: 'ok.js' },
      { context: 'file-write', content: 'new = 1', filePath: 'src/app.py' }
    ];
    // Codex wraps the patch in an object, Copilot sends it as a string.
    assert.deepEqual(readOperations('apply_patch', { command: patch('new = 1') }), expected);
    assert.deepEqual(readOperations('Edit', patch('new = 1')), expected);
  });

  it('follows renames and ignores deleted files', () => {
    const operations = readOperations('apply_patch', {
      command: '*** Begin Patch\n*** Delete File: gone.py\n*** Update File: a.txt\n*** Move to: a.py\n@@\n+x = 1\n*** End Patch'
    });
    assert.deepEqual(operations, [{ context: 'file-write', content: 'x = 1', filePath: 'a.py' }]);
  });

  it('finds patches applied through the shell', () => {
    const operations = readOperations('Bash', { command: `apply_patch <<'EOF'\n${patch('new = 1')}EOF` });
    assert.deepEqual(operations.map(o => o.context), ['bash', 'file-write', 'file-write']);
  });

  it('reads single-file edits from each agent', () => {
    const inputs = [
      ['Write', { file_path: 'a.py', content: 'x' }],
      ['Edit', { file_path: 'a.py', old_string: 'y', new_string: 'x' }],
      ['NotebookEdit', { notebook_path: 'a.py', new_source: 'x' }],
      ['Write', { path: 'a.py', file_text: 'x' }],
      ['Edit', { path: 'a.py', old_str: 'y', new_str: 'x' }]
    ];
    for (const [tool, input] of inputs) {
      assert.deepEqual(readOperations(tool, input), [{ context: 'file-write', content: 'x', filePath: 'a.py' }], JSON.stringify(input));
    }
  });

  it('checks PowerShell commands like Bash commands', () => {
    assert.equal(readOperations('PowerShell', { command: 'ls' })[0].context, 'bash');
  });

  it('returns nothing for tools it does not check', () => {
    assert.deepEqual(readOperations('Read', { path: 'a.py' }), []);
    assert.deepEqual(readOperations('Write', undefined), []);
  });
});

describe('Agent hooks', () => {
  let home, project;

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'qv-home-'));
    project = mkdtempSync(join(tmpdir(), 'qv-project-'));
    writeFileSync(join(project, 'package.json'), '{}');
  });

  afterEach(() => {
    rmSync(home, { recursive: true, force: true });
    rmSync(project, { recursive: true, force: true });
  });

  /** Runs from the plugin folder, like Copilot does. Returns the parsed answer or null. */
  function hook(script, agent, input) {
    const result = spawnSync(process.execPath, [join(ROOT, 'scripts', `${script}.mjs`), '--agent', agent], {
      cwd: ROOT,
      input: JSON.stringify({ session_id: 's/1', cwd: project, ...input }),
      encoding: 'utf8',
      env: { ...process.env, HOME: home, USERPROFILE: home }
    });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, '');
    return result.stdout ? JSON.parse(result.stdout) : null;
  }

  const badPatch = { tool_name: 'apply_patch', tool_input: { command: patch('new = eval(x)') } };
  const goodPatch = { tool_name: 'apply_patch', tool_input: { command: patch('new = 1') } };

  it('blocks in the format Codex reads', () => {
    const answer = hook('pre-tool-gate', 'codex', badPatch);
    assert.deepEqual(Object.keys(answer), ['decision', 'reason']);
    assert.equal(answer.decision, 'block');
    assert.match(answer.reason, /no-eval\] src\/app\.py: /);
  });

  it('blocks in the format Copilot reads', () => {
    const answer = hook('pre-tool-gate', 'copilot', { tool_name: 'Edit', tool_input: patch('new = eval(x)') });
    assert.equal(answer.permissionDecision, 'deny');
    assert.match(answer.permissionDecisionReason, /no-eval/);
  });

  it('says nothing when there is no problem', () => {
    for (const agent of ['codex', 'copilot']) assert.equal(hook('pre-tool-gate', agent, goodPatch), null);
  });

  it('uses the config of the project in the hook input', () => {
    writeFileSync(join(project, '.quadruple-verification.json'), '{"disabledRules":["no-eval"]}');
    assert.equal(hook('pre-tool-gate', 'codex', badPatch), null);
  });

  it('keeps one log per session, outside Claude Code folders', () => {
    hook('pre-tool-gate', 'codex', goodPatch);
    hook('post-tool-audit', 'codex', goodPatch);
    const dir = join(home, '.quadruple-verification', 'audit');
    assert.deepEqual(readdirSync(dir).filter(name => name.endsWith('.jsonl')), ['s_1.jsonl']);
    const entries = readFileSync(join(dir, 's_1.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line));
    assert.deepEqual(entries.map(e => e.event), ['pre-tool', 'post-tool']);
    assert.deepEqual(entries[1].metadata.filePaths, ['ok.js', 'src/app.py']);
    assert.ok(!existsSync(join(home, '.claude')));
  });

  it('writes no log when the audit is turned off', () => {
    writeFileSync(join(project, '.quadruple-verification.json'), '{"audit":{"enabled":false}}');
    hook('pre-tool-gate', 'codex', goodPatch);
    assert.ok(!existsSync(join(home, '.quadruple-verification')));
  });

  it('asks for one review after file changes', () => {
    hook('post-tool-audit', 'codex', goodPatch);
    const answer = hook('stop-gate', 'codex', { stop_hook_active: false });
    assert.equal(answer.decision, 'block');
    assert.match(answer.reason, /SECURITY REVIEW/);
    assert.equal(hook('stop-gate', 'codex', { stop_hook_active: false }), null);
  });

  it('does not ask for a review again when the review itself changed files', () => {
    hook('post-tool-audit', 'copilot', goodPatch);
    assert.equal(hook('stop-gate', 'copilot', { stop_hook_active: true }), null);
    assert.equal(hook('stop-gate', 'copilot', { stop_hook_active: false }), null);
  });

  it('does not ask for a review when nothing changed', () => {
    hook('post-tool-audit', 'codex', { tool_name: 'Bash', tool_input: { command: 'ls' } });
    assert.equal(hook('stop-gate', 'codex', { stop_hook_active: false }), null);
  });

  it('checks the research files of the project in the hook input', () => {
    mkdirSync(join(project, 'research'));
    writeFileSync(join(project, 'research', 'a.md'), 'Studies show growth.');
    assert.match(hook('stop-gate', 'codex', { stop_hook_active: false }).reason, /vague language/);
  });

  it('leaves the review to the prompt hook in Claude Code', () => {
    hook('post-tool-audit', 'claude', { tool_name: 'Write', tool_input: { file_path: 'a.py', content: 'x = 1' } });
    assert.equal(hook('stop-gate', 'claude', { stop_hook_active: false }), null);
  });
});

describe('Agent packages', () => {
  const claude = readJSON('.claude-plugin/plugin.json');

  for (const [agent, manifest] of [['codex', '.codex-plugin/plugin.json'], ['copilot', '.github/plugin/plugin.json']]) {
    it(`${agent} manifest matches the Claude Code plugin and points to its own hooks`, () => {
      const plugin = readJSON(manifest);
      assert.equal(plugin.name, claude.name);
      assert.equal(plugin.version, claude.version);

      const hooks = Object.values(readJSON(plugin.hooks).hooks).flat();
      const commands = hooks.map(entry => (entry.hooks ? entry.hooks[0] : entry).command);
      assert.deepEqual(commands, ['pre-tool-gate', 'post-tool-audit', 'stop-gate'].map(script =>
        `node "\${CLAUDE_PLUGIN_ROOT}/scripts/${script}.mjs" --agent ${agent}`
      ));
    });
  }

  it('gives other agents the same review sections as Claude Code', () => {
    const prompt = readJSON('hooks/hooks.json').hooks.Stop[0].hooks.find(h => h.type === 'prompt').prompt;
    const sections = getReviewPrompt().split('\n\n').filter(part => part.startsWith('==='));
    assert.equal(sections.length, 4);
    for (const section of sections) assert.ok(prompt.includes(section), section);
  });

  it('respects the Cycle 3 switches', () => {
    assert.equal(getReviewPrompt({ cycle3: { enabled: false } }), '');
    assert.ok(!getReviewPrompt({ cycle3: { sections: { security: false } } }).includes('SECURITY REVIEW'));
  });
});

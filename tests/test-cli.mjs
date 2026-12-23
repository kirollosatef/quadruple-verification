/**
 * CLI installer tests — a stand-in `claude` command records how it was called.
 */

import { describe, it, before, after } from 'node:test';
import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CLI = join(ROOT, 'bin', 'cli.mjs');
const readJSON = path => JSON.parse(readFileSync(join(ROOT, path), 'utf8'));

describe('CLI installer', () => {
  let tmp, calls, legacyDir;

  before(() => {
    tmp = mkdtempSync(join(tmpdir(), 'qv-cli-'));
    calls = join(tmp, 'calls.txt');
    legacyDir = join(tmp, '.claude', 'plugins', 'customgpt-claude-quadruple-verification');

    const recorder = join(tmp, 'recorder.mjs');
    writeFileSync(recorder, `
      import { appendFileSync } from 'node:fs';
      const args = process.argv.slice(2).join(' ');
      appendFileSync(${JSON.stringify(calls)}, args + '\\n');
      if (args === 'plugin marketplace list') console.log(process.env.MARKETPLACES || '');
      if (process.env.FAIL_ON&& args.includes(process.env.FAIL_ON)) {
        console.error('boom');
        process.exit(1);
      }
    `);
    const bin = join(tmp, 'bin');
    mkdirSync(bin);
    for (const name of ['claude', 'codex', 'copilot']) {
      writeFileSync(join(bin, `${name}.cmd`), `@"${process.execPath}" "${recorder}" %*\r\n`);
      writeFileSync(join(bin, name), `#!/bin/sh\nexec "${process.execPath}" "${recorder}" "$@"\n`);
      chmodSync(join(bin, name), 0o755);
    }
  });

  after(() => rmSync(tmp, { recursive: true, force: true }));

  function runCli(args = [], env = {}) {
    rmSync(calls, { force: true });
    // Windows env names ignore case, so drop the original before setting our own PATH.
    const base = Object.fromEntries(Object.entries(process.env).filter(([key]) => key.toUpperCase() !== 'PATH'));
    const result = spawnSync(process.execPath, [CLI, ...args], {
      encoding: 'utf8',
      env: {
        ...base,
        PATH: [join(tmp, 'bin'), process.env.PATH].join(delimiter),
        HOME: tmp,
        USERPROFILE: tmp,
        ...env
      }
    });
    const recorded = existsSync(calls) ? readFileSync(calls, 'utf8').trim().split('\n') : [];
    return { ...result, calls: recorded };
  }

  it('installs through the Claude Code marketplace', () => {
    const result = runCli();
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(result.calls, [
      '--version',
      'plugin marketplace list',
      'plugin marketplace add kirollosatef/quadruple-verification',
      'plugin install quadruple-verification@customgpt-quadruple-verification',
      'plugin update quadruple-verification@customgpt-quadruple-verification'
    ]);
  });

  it('keeps a marketplace that was added from the old repo name', () => {
    const result = runCli([], { MARKETPLACES: 'customgpt-quadruple-verification' });
    assert.equal(result.status, 0, result.stderr);
    assert.ok(result.calls.includes('plugin marketplace update customgpt-quadruple-verification'));
    assert.ok(!result.calls.some(call => call.startsWith('plugin marketplace add')));
  });

  it('stops and shows the error when a step fails', () => {
    const result = runCli([], { FAIL_ON: 'plugin install' });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /boom/);
    assert.doesNotMatch(result.stdout, /Restart Claude Code/);
  });

  it('points out folders left by older installers without deleting them', () => {
    mkdirSync(legacyDir, { recursive: true });
    const result = runCli();
    assert.match(result.stdout, /customgpt-claude-quadruple-verification/);
    assert.ok(existsSync(legacyDir));
  });

  it('removes the plugin and leftover folders on uninstall', () => {
    mkdirSync(legacyDir, { recursive: true });
    const result = runCli(['--uninstall']);
    assert.equal(result.status, 0, result.stderr);
    assert.ok(result.calls.includes('plugin uninstall quadruple-verification@customgpt-quadruple-verification'));
    assert.ok(!existsSync(legacyDir));
  });

  it('installs in Codex and says the hooks need trust', () => {
    const result = runCli(['--agent', 'codex']);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(result.calls.slice(2), [
      'plugin marketplace add kirollosatef/quadruple-verification',
      'plugin add quadruple-verification@customgpt-quadruple-verification'
    ]);
    assert.match(result.stdout, /\/hooks/);
  });

  it('installs in and uninstalls from Copilot', () => {
    assert.ok(runCli(['--agent', 'copilot']).calls.includes('plugin install quadruple-verification@customgpt-quadruple-verification'));
    const result = runCli(['--uninstall', '--agent', 'copilot']);
    assert.deepEqual(result.calls, ['--version', 'plugin uninstall quadruple-verification@customgpt-quadruple-verification']);
  });

  it('rejects unknown commands and agents instead of installing', () => {
    for (const args of [['--hlep'], ['--agent', 'nope'], ['--agent']]) {
      const result = runCli(args);
      assert.equal(result.status, 2, args.join(' '));
      assert.deepEqual(result.calls, []);
    }
  });
});

describe('Plugin identity', () => {
  const marketplace = readJSON('.claude-plugin/marketplace.json');
  const plugin = readJSON('.claude-plugin/plugin.json');

  it('uses one plugin id in both manifests', () => {
    assert.equal(marketplace.plugins[0].name, plugin.name);
  });

  it('moves users of the old plugin id to the new one', () => {
    assert.equal(marketplace.renames['customgpt-claude-quadruple-verification'], plugin.name);
  });

  it('keeps plugin.json and package.json on the same version', () => {
    assert.equal(plugin.version, readJSON('package.json').version);
  });

  it('enables the real plugin id in the team settings template', () => {
    const settings = readJSON('docs/team-setup/settings.json');
    assert.deepEqual(Object.keys(settings.extraKnownMarketplaces), [marketplace.name]);
    assert.deepEqual(settings.enabledPlugins, { [`${plugin.name}@${marketplace.name}`]: true });
  });
});

#!/usr/bin/env node

// Quadruple Verification — CLI
// Usage: npx @customgpt/claude-quadruple-verification [verify|--help|--version|--verify|--uninstall]

import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { homedir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { runVerify, VERIFY_USAGE } from '../scripts/verify.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const REPO = 'kirollosatef/quadruple-verification';
const MARKETPLACE = 'customgpt-quadruple-verification';
const PLUGIN = `quadruple-verification@${MARKETPLACE}`;

// Installers before 2.3.0 copied files here. Claude Code never loads these folders.
const LEGACY_DIRS = [
  'customgpt-claude-quadruple-verification',
  'customgpt-quadruple-verification'
].map(name => join(homedir(), '.claude', 'plugins', name));

// ── Helpers ──

function log(msg = '') { console.log(msg && `  ${msg}`); }
function ok(msg)  { console.log(`  \x1b[32m✓\x1b[0m ${msg}`); }
function warn(msg){ console.log(`  \x1b[33m!\x1b[0m ${msg}`); }
function err(msg) { console.error(`  \x1b[31m✗\x1b[0m ${msg}`); }

function title(text) {
  log();
  log(`\x1b[1mQuadruple Verification\x1b[0m — ${text}`);
  log();
}

function getVersion() {
  return JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version;
}

/**
 * Run a Claude Code command. The arguments are always constants from this file,
 * so going through the shell is safe. Windows needs it to find claude.cmd.
 */
function claude(args) {
  const result = spawnSync(`claude ${args}`, { shell: true, encoding: 'utf8', windowsHide: true });
  return { ok: result.status === 0, output: `${result.stdout || ''}${result.stderr || ''}`.trim() };
}

function requireClaude() {
  if (claude('--version').ok) return;
  err('Claude Code was not found. Install it from https://claude.com/claude-code, then run this again.');
  process.exit(1);
}

function run(label, args) {
  const result = claude(args);
  if (!result.ok) {
    err(`This command failed: claude ${args}`);
    if (result.output) console.error(result.output);
    process.exit(1);
  }
  ok(label);
}

// ── Commands ──

function showHelp() {
  console.log(`
  \x1b[1mQuadruple Verification\x1b[0m v${getVersion()}

  Catch security bugs, placeholder code, and hallucinated claims
  in AI-generated code — before it ships.

  \x1b[1mUsage:\x1b[0m
    npx @customgpt/claude-quadruple-verification [command]

  \x1b[1mCommands:\x1b[0m
    (no args)     Install or update the plugin in Claude Code
    verify        Check code without an agent (see below)
    --help, -h    Show this help message
    --version, -v Print version number
    --verify      Run the smoke test
    --uninstall   Remove the plugin from Claude Code

  \x1b[1mChecking code without an agent:\x1b[0m
${VERIFY_USAGE}

  \x1b[1mDocs:\x1b[0m https://github.com/${REPO}
`);
}

function runSmokeTest() {
  const result = spawnSync(process.execPath, [join(ROOT, 'install', 'verify.mjs')], { stdio: 'inherit' });
  process.exit(result.status ?? 1);
}

function runInstall() {
  title('Install');
  requireClaude();

  // Claude Code refuses to add the same marketplace from a second address, and
  // earlier users added it from the repo's old name. That address still works.
  if (claude('plugin marketplace list').output.includes(MARKETPLACE)) {
    run('Updated the marketplace', `plugin marketplace update ${MARKETPLACE}`);
  } else {
    run('Added the marketplace', `plugin marketplace add ${REPO}`);
  }
  run('Installed the plugin', `plugin install ${PLUGIN}`);
  // Installing again does not upgrade a copy that is already there.
  run('Checked for a newer version', `plugin update ${PLUGIN}`);

  const unused = LEGACY_DIRS.filter(dir => existsSync(dir));
  if (unused.length > 0) {
    log();
    warn('An older installer left files that Claude Code does not use. You can delete them:');
    unused.forEach(dir => log(`  ${dir}`));
  }

  log();
  log('Restart Claude Code to start using it.');
  log();
}

function runUninstall() {
  title('Uninstall');
  requireClaude();

  run('Removed the plugin', `plugin uninstall ${PLUGIN}`);
  for (const dir of LEGACY_DIRS.filter(d => existsSync(d))) {
    rmSync(dir, { recursive: true, force: true });
    ok(`Removed ${dir}`);
  }
  log();
}

// ── Main ──

const COMMANDS = {
  'verify': () => { process.exitCode = runVerify(process.argv.slice(3)); },
  '--help': showHelp,
  '-h': showHelp,
  '--version': () => console.log(getVersion()),
  '-v': () => console.log(getVersion()),
  '--verify': runSmokeTest,
  '--uninstall': runUninstall
};

const arg = process.argv[2];

if (!arg) {
  runInstall();
} else if (Object.hasOwn(COMMANDS, arg)) {
  COMMANDS[arg]();
} else {
  err(`Unknown command: ${arg}`);
  showHelp();
  process.exit(2);
}

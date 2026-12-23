#!/usr/bin/env node

// Quadruple Verification — CLI
// Usage: npx @customgpt/claude-quadruple-verification [verify|--help|--version|--verify|--uninstall] [--agent <name>]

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

// "add" can fail when the marketplace is already there, so it only runs when it is
// missing. "update" is for agents where installing again keeps the old version.
const AGENTS = {
  claude: {
    label: 'Claude Code',
    website: 'https://claude.com/claude-code',
    refresh: `plugin marketplace update ${MARKETPLACE}`,
    install: `plugin install ${PLUGIN}`,
    update: `plugin update ${PLUGIN}`,
    uninstall: `plugin uninstall ${PLUGIN}`,
    nextStep: 'Restart Claude Code to start using it.'
  },
  codex: {
    label: 'Codex',
    website: 'https://developers.openai.com/codex',
    refresh: `plugin marketplace upgrade ${MARKETPLACE}`,
    install: `plugin add ${PLUGIN}`,
    uninstall: `plugin remove ${PLUGIN}`,
    nextStep: 'One more step: open Codex, run /hooks and trust the hooks. Codex skips them until you do, and asks again after updates.'
  },
  copilot: {
    label: 'Copilot CLI',
    website: 'https://github.com/github/copilot-cli',
    refresh: `plugin marketplace update ${MARKETPLACE}`,
    install: `plugin install ${PLUGIN}`,
    update: `plugin update ${PLUGIN}`,
    uninstall: `plugin uninstall ${PLUGIN}`,
    nextStep: 'Restart Copilot CLI to start using it.'
  }
};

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
 * Run an agent's own command line. The name and arguments are always constants
 * from this file, so going through the shell is safe. Windows needs it to find
 * .cmd files.
 */
function callAgent(name, args) {
  const result = spawnSync(`${name} ${args}`, { shell: true, encoding: 'utf8', windowsHide: true });
  return { ok: result.status === 0, output: `${result.stdout || ''}${result.stderr || ''}`.trim() };
}

function requireAgent(name) {
  if (callAgent(name, '--version').ok) return;
  const { label, website } = AGENTS[name];
  err(`${label} was not found. Install it from ${website}, then run this again.`);
  process.exit(1);
}

function run(name, label, args) {
  const result = callAgent(name, args);
  if (!result.ok) {
    err(`This command failed: ${name} ${args}`);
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
    npx @customgpt/claude-quadruple-verification [command] [--agent <name>]

  \x1b[1mCommands:\x1b[0m
    (no args)     Install or update the plugin
    verify        Check code without an agent (see below)
    --help, -h    Show this help message
    --version, -v Print version number
    --verify      Run the smoke test
    --uninstall   Remove the plugin

  \x1b[1mAgents:\x1b[0m
    --agent       ${Object.keys(AGENTS).join(', ')} (default: claude)

  \x1b[1mChecking code without an agent:\x1b[0m
${VERIFY_USAGE}

  \x1b[1mDocs:\x1b[0m https://github.com/${REPO}
`);
}

function runSmokeTest() {
  const result = spawnSync(process.execPath, [join(ROOT, 'install', 'verify.mjs')], { stdio: 'inherit' });
  process.exit(result.status ?? 1);
}

function runInstall(name) {
  const agent = AGENTS[name];
  title(`Install in ${agent.label}`);
  requireAgent(name);

  // Claude Code refuses to add the same marketplace from a second address, and
  // earlier users added it from the repo's old name. That address still works.
  if (callAgent(name, 'plugin marketplace list').output.includes(MARKETPLACE)) {
    run(name, 'Updated the marketplace', agent.refresh);
  } else {
    run(name, 'Added the marketplace', `plugin marketplace add ${REPO}`);
  }
  run(name, 'Installed the plugin', agent.install);
  if (agent.update) run(name, 'Checked for a newer version', agent.update);

  const unused = name === 'claude' ? LEGACY_DIRS.filter(dir => existsSync(dir)) : [];
  if (unused.length > 0) {
    log();
    warn('An older installer left files that Claude Code does not use. You can delete them:');
    unused.forEach(dir => log(`  ${dir}`));
  }

  log();
  log(agent.nextStep);
  log();
}

function runUninstall(name) {
  const agent = AGENTS[name];
  title(`Uninstall from ${agent.label}`);
  requireAgent(name);

  run(name, 'Removed the plugin', agent.uninstall);
  const unused = name === 'claude' ? LEGACY_DIRS.filter(dir => existsSync(dir)) : [];
  for (const dir of unused) {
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

const args = process.argv.slice(2);
let agentName = 'claude';
const agentFlag = args.indexOf('--agent');
if (agentFlag !== -1) [, agentName] = args.splice(agentFlag, 2);

const arg = args[0];

if (!Object.hasOwn(AGENTS, agentName)) {
  err(`Unknown agent: ${agentName}. Choose one of: ${Object.keys(AGENTS).join(', ')}`);
  process.exit(2);
} else if (!arg) {
  runInstall(agentName);
} else if (Object.hasOwn(COMMANDS, arg)) {
  COMMANDS[arg](agentName);
} else {
  err(`Unknown command: ${arg}`);
  showHelp();
  process.exit(2);
}

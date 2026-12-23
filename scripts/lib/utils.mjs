/**
 * Shared utilities for quadruple verification hooks.
 * Zero dependencies — Node.js built-ins only.
 */

import { resolve, dirname } from 'node:path';
import { existsSync } from 'node:fs';

/**
 * Which agent called this hook, from "--agent <name>". Claude Code is the default.
 */
export function getAgent() {
  const index = process.argv.indexOf('--agent');
  return index === -1 ? 'claude' : process.argv[index + 1];
}

/**
 * Read the hook input and move into the project it is about.
 * Copilot starts plugin hooks inside the plugin's own folder, so the current
 * directory alone does not tell us which project's config and research to use.
 */
export async function readHookInput() {
  const input = await readStdinJSON();
  if (input?.cwd && existsSync(input.cwd)) process.chdir(input.cwd);
  if (input?.session_id) _cachedSessionId = String(input.session_id).replace(/[^\w-]/g, '_');
  return input;
}

/**
 * Read all of stdin as a string. Returns parsed JSON.
 * Agents pipe hook input as a single JSON blob on stdin.
 */
async function readStdinJSON() {
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf-8').trim();
  if (!raw) return null;
  return JSON.parse(raw);
}

/**
 * Stop the pending tool call and tell the agent why.
 *
 * There is no matching approve(): Claude Code treats "approve" as permission to
 * skip the user's own permission prompt. A clean result must print nothing, so
 * the normal permission flow still runs.
 */
export function denyTool(reason) {
  const output = getAgent() === 'copilot'
    ? { permissionDecision: 'deny', permissionDecisionReason: reason }
    : { decision: 'block', reason };
  process.stdout.write(JSON.stringify(output));
}

/**
 * Keep the agent working instead of finishing. Every supported agent reads this
 * shape from a Stop hook.
 */
export function continueWork(reason) {
  process.stdout.write(JSON.stringify({ decision: 'block', reason }));
}

/**
 * Detect file extension from a file path string.
 * Returns lowercase extension with dot (e.g. ".py", ".js") or "" if none.
 */
export function getFileExtension(filePath) {
  if (!filePath || typeof filePath !== 'string') return '';
  const lastDot = filePath.lastIndexOf('.');
  if (lastDot === -1 || lastDot === filePath.length - 1) return '';
  return filePath.slice(lastDot).toLowerCase();
}

/**
 * Check if a file path is a research markdown file.
 * Returns true if extension is .md AND path contains /research/ or filename contains "research".
 * Normalizes backslashes for cross-OS support.
 */
export function isResearchFile(filePath) {
  if (!filePath || typeof filePath !== 'string') return false;
  const normalized = filePath.replace(/\\/g, '/').toLowerCase();
  if (!normalized.endsWith('.md')) return false;
  // Path contains a /research/ directory segment, starts with research/, or filename contains "research"
  const fileName = normalized.split('/').pop() || '';
  return normalized.includes('/research/') || normalized.startsWith('research/') || fileName.includes('research');
}

/**
 * Determine the project root directory.
 * Walks up from CWD looking for .git, package.json, or .claude directory.
 * Falls back to CWD.
 */
export function findProjectRoot(startDir) {
  let dir = startDir || process.cwd();
  const markers = ['.git', 'package.json', '.claude', '.quadruple-verification.json'];

  for (let i = 0; i < 20; i++) {
    for (const marker of markers) {
      if (existsSync(resolve(dir, marker))) {
        return dir;
      }
    }
    const parent = dirname(dir);
    if (parent === dir) break; // reached filesystem root
    dir = parent;
  }
  return startDir || process.cwd();
}

/**
 * Get the plugin's own root directory (two levels up from scripts/lib/).
 */
export function getPluginRoot() {
  return resolve(dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..');
}

/**
 * Session ID from the hook input, the environment, or the current time.
 * Cached per process so all log entries go to the same file.
 */
let _cachedSessionId = null;
export function getSessionId() {
  if (!_cachedSessionId) {
    _cachedSessionId = process.env.CLAUDE_SESSION_ID || `session-${Date.now()}`;
  }
  return _cachedSessionId;
}

/**
 * Safe wrapper — catches errors and exits cleanly (fail-open).
 * If the hook crashes, it gives no decision and the agent's normal permission
 * flow decides. The exit code must stay 0: Copilot denies the call otherwise.
 */
export async function failOpen(fn) {
  try {
    await fn();
  } catch (err) {
    // Log error to stderr for debugging but don't block
    process.stderr.write(`[quadruple-verify] Error (fail-open): ${err.message}\n`);
    process.exit(0);
  }
}

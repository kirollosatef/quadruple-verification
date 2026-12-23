#!/usr/bin/env node

/**
 * Stop Gate — Runs when the agent is about to finish.
 *
 *   1. Cycle 4: checks the project's research files and keeps the agent working
 *      while any of them has problems
 *   2. Cycle 3: asks the agent to review its work once if it changed files.
 *      Claude Code gets this review from the prompt hook in hooks.json instead.
 *   3. Fails open on any crash (the agent may finish)
 *
 * Usage: node stop-gate.mjs [--agent claude|codex|copilot]
 *
 * Zero dependencies — Node.js built-ins only.
 */

import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { continueWork, failOpen, findProjectRoot, getAgent, isResearchFile, readHookInput } from './lib/utils.mjs';
import { takeReviewRequest } from './lib/audit-logger.mjs';
import { getReviewPrompt } from './lib/review-prompt.mjs';
import { runCycle4 } from './lib/research-verifier.mjs';
import { loadConfig } from './lib/config-loader.mjs';

await failOpen(async () => {
  const input = await readHookInput();
  const config = loadConfig();
  const requests = [checkResearchFiles(config)];

  if (getAgent() !== 'claude') {
    const needsReview = takeReviewRequest(config);
    // Not every agent limits how often a hook can keep it going, so ask once per
    // turn.
    if (input?.stop_hook_active) return;
    if (needsReview) requests.push(getReviewPrompt(config));
  }

  const message = requests.filter(Boolean).join('\n\n');
  if (message) continueWork(message);
});

/**
 * Run Cycle 4 on the project's research files.
 * @returns {string} What to fix, or '' when there is nothing
 */
function checkResearchFiles(config) {
  if (config.cycle4?.enabled === false) return '';

  const projectRoot = findProjectRoot(process.cwd());

  // Directories to scan for research files
  const searchDirs = [
    resolve(projectRoot, 'docs', 'research'),
    resolve(projectRoot, 'research'),
    resolve(projectRoot, 'docs')
  ];

  const violations = [];

  for (const dir of searchDirs) {
    if (!existsSync(dir)) continue;

    const files = findMarkdownFiles(dir, 5);
    for (const filePath of files) {
      if (!isResearchFile(filePath)) continue;

      try {
        const content = readFileSync(filePath, 'utf-8');
        const fileViolations = runCycle4(content, filePath, config);
        if (fileViolations.length > 0) {
          violations.push({ filePath, violations: fileViolations });
        }
      } catch {
        // Skip unreadable files
      }
    }
  }

  if (violations.length === 0) return '';

  const summary = violations.map(({ filePath, violations: vs }) => {
    const msgs = vs.map(v => `  [Cycle ${v.cycle} - ${v.ruleId}] ${v.message}`).join('\n');
    return `File: ${filePath}\n${msgs}`;
  }).join('\n\n');

  return `Quadruple Verification BLOCKED session completion:\n\n${summary}\n\nFix these research file issues before completing.`;
}

/**
 * Recursively find .md files in a directory, up to maxDepth levels.
 * Skips node_modules and dot-directories.
 */
function findMarkdownFiles(dir, maxDepth, currentDepth = 0) {
  if (currentDepth >= maxDepth) return [];

  const results = [];

  try {
    const entries = readdirSync(dir);
    for (const entry of entries) {
      // Skip node_modules and dot-directories
      if (entry === 'node_modules' || entry.startsWith('.')) continue;

      const fullPath = join(dir, entry);
      try {
        const stat = statSync(fullPath);
        if (stat.isDirectory()) {
          results.push(...findMarkdownFiles(fullPath, maxDepth, currentDepth + 1));
        } else if (stat.isFile() && entry.endsWith('.md')) {
          results.push(fullPath);
        }
      } catch {
        // Skip inaccessible entries
      }
    }
  } catch {
    // Skip inaccessible directories
  }

  return results;
}

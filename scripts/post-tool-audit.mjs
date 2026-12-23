#!/usr/bin/env node

/**
 * Post-Tool Audit — Non-blocking audit logger for every tool operation.
 *
 * This PostToolUse hook:
 *   1. Reads the tool execution result from stdin
 *   2. Logs the operation to the JSONL audit trail
 *   3. Optionally runs LLM advisory analysis (when config.llm.enabled)
 *   4. Notes file changes, so the Stop hook can ask for a review
 *   5. Always exits 0 (never blocks)
 *
 * Usage: node post-tool-audit.mjs [--agent claude|codex|copilot]
 */

import { readHookInput, getAgent, isResearchFile, failOpen } from './lib/utils.mjs';
import { logPostTool, logEntry, requestReview } from './lib/audit-logger.mjs';
import { loadConfig } from './lib/config-loader.mjs';
import { readOperations } from './lib/operations.mjs';

await failOpen(async () => {
  const input = await readHookInput();
  if (!input) {
    process.exit(0);
  }

  const config = loadConfig();
  const toolName = input.tool_name || 'unknown';
  const toolInput = input.tool_input || {};

  // Extract relevant metadata (avoid logging full content for privacy)
  const metadata = {};

  const files = readOperations(toolName, toolInput)
    .filter(operation => operation.context === 'file-write')
    .map(operation => operation.filePath);
  const filePath = toolInput.file_path || files[0];

  if (filePath) {
    metadata.filePath = filePath;
  }
  if (files.length > 1) {
    metadata.filePaths = files;
  }
  if (toolInput.command) {
    // Log first 200 chars of command for auditability without excessive data
    metadata.command = toolInput.command.slice(0, 200);
  }
  if (toolInput.url) {
    metadata.url = toolInput.url;
  }
  if (toolInput.pattern) {
    metadata.pattern = toolInput.pattern;
  }

  // Add applicable cycles context based on file type
  if (filePath) {
    metadata.applicableCycles = isResearchFile(filePath)
      ? 'Cycle 4 (Research Verification)'
      : 'Cycles 1-3';
  }

  // Log the tool use
  logPostTool(toolName, metadata, config);

  if (files.length > 0 && getAgent() !== 'claude') {
    requestReview(config);
  }

  // Optional: LLM advisory analysis (fire-and-forget within timeout)
  if (config.llm?.enabled && toolInput.content) {
    try {
      const { runAdvisory } = await import('./lib/llm-advisor.mjs');
      const findings = await runAdvisory(toolInput.content, config, metadata);
      if (findings.length > 0) {
        logEntry({
          event: 'llm-advisory',
          tool: toolName,
          decision: 'advisory',
          violations: findings,
          metadata
        }, config);
      }
    } catch (err) {
      // LLM advisory failures are silent — never block
      process.stderr.write(`[quadruple-verify] LLM advisory error: ${err.message}\n`);
    }
  }

  // Always exit cleanly — never block
  process.exit(0);
});

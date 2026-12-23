#!/usr/bin/env node

/**
 * Pre-Tool Gate — Checks a tool call before it runs (Cycles 1, 2 and 4).
 *
 * This is the main PreToolUse hook, for every supported agent:
 *   1. Reads the hook input from stdin (JSON)
 *   2. Turns the tool call into operations (see lib/operations.mjs)
 *   3. Runs the rules on each operation
 *   4. Answers with a denial on violation, and prints nothing otherwise
 *   5. Logs the decision to the audit trail
 *   6. Fails open on any crash (the agent's normal permission flow decides)
 *
 * Usage: node pre-tool-gate.mjs [--agent claude|codex|copilot]
 */

import { readHookInput, denyTool, getFileExtension, failOpen } from './lib/utils.mjs';
import { readOperations } from './lib/operations.mjs';
import { checkOperation } from './lib/verifier.mjs';
import { logPreTool } from './lib/audit-logger.mjs';
import { loadConfig } from './lib/config-loader.mjs';

await failOpen(async () => {
  const input = await readHookInput();
  if (!input) return;

  const config = loadConfig();
  const toolName = input.tool_name || '';
  const operations = readOperations(toolName, input.tool_input);

  if (operations.length === 0) {
    logPreTool(toolName, 'approve', [], { reason: 'no-content' }, config);
    return;
  }

  const violations = operations.flatMap(operation =>
    checkOperation(operation, config).map(violation => ({ ...violation, filePath: operation.filePath }))
  );
  const metadata = { fileExt: getFileExtension(operations[0].filePath), context: operations[0].context };

  if (violations.length === 0) {
    logPreTool(toolName, 'approve', [], metadata, config);
    return;
  }

  const reasons = violations.map(({ cycle, ruleId, message, filePath }) => {
    // Only a call that touches several files needs to say which one is meant.
    const place = operations.length > 1 && filePath ? `${filePath}: ` : '';
    return `[Cycle ${cycle} - ${ruleId}] ${place}${message}`;
  });

  logPreTool(toolName, 'block', violations, metadata, config);
  denyTool(`Quadruple Verification BLOCKED this operation:\n\n${reasons.join('\n\n')}\n\nFix these issues and try again.`);
});

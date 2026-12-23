/**
 * Verifier — The one place that decides which cycles check a piece of content.
 * Agent hooks and the command line both go through here.
 *
 * Zero dependencies — Node.js built-ins only.
 */

import { runCycle1, runCycle2 } from './rules-engine.mjs';
import { runCycle4 } from './research-verifier.mjs';
import { getFileExtension, isResearchFile } from './utils.mjs';

/**
 * @param {object} operation
 * @param {string} operation.content - Text to check: file content, a command, or a URL
 * @param {string} operation.context - 'file-write' | 'bash' | 'mcp' | 'web'
 * @param {string} [operation.filePath] - Only for 'file-write'
 * @param {object} config - Merged configuration
 * @returns {Array<{ruleId: string, cycle: number, message: string, index?: number}>}
 */
export function checkOperation({ content, context, filePath = '' }, config = {}) {
  if (!content) return [];

  // Research files → Cycle 4 only. Everything else → Cycles 1 + 2.
  if (isResearchFile(filePath) && config.cycle4?.enabled !== false) {
    return runCycle4(content, filePath, config);
  }

  const fileExt = getFileExtension(filePath);
  return [
    ...(config.cycle1?.enabled === false ? [] : runCycle1(content, fileExt, context, config, filePath)),
    ...(config.cycle2?.enabled === false ? [] : runCycle2(content, fileExt, context, config))
  ];
}

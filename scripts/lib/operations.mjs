/**
 * Operations — Turns any agent's tool call into the pieces we can check.
 *
 * Agents name tools and fields differently, and some send a whole patch for
 * several files at once. Everything after this module only sees operations:
 *   { context: 'file-write' | 'bash' | 'web' | 'mcp', content, filePath }
 *
 * Zero dependencies — Node.js built-ins only.
 */

const SHELL_TOOLS = ['bash', 'powershell'];
const FILE_TOOLS = ['write', 'edit', 'notebookedit', 'apply_patch'];
const WEB_TOOLS = ['webfetch', 'websearch'];

const PATCH_START = '*** Begin Patch';

/**
 * @param {string} toolName
 * @param {object|string} toolInput - Copilot sends patches as a plain string
 * @returns {Array<{context: string, content: string, filePath: string}>}
 */
export function readOperations(toolName, toolInput) {
  const name = (toolName || '').toLowerCase();
  const input = toolInput || {};

  if (SHELL_TOOLS.includes(name)) {
    const command = input.command || '';
    const operations = [operation('bash', command)];
    // Some models apply patches through the shell.
    if (command.includes(PATCH_START)) operations.push(...parsePatch(command));
    return operations.filter(hasContent);
  }

  if (FILE_TOOLS.includes(name)) {
    const patch = typeof input === 'string' ? input : input.command;
    const operations = typeof patch === 'string' ? parsePatch(patch) : [readFileEdit(input)];
    return operations.filter(hasContent);
  }

  if (WEB_TOOLS.includes(name)) {
    return [operation('web', input.url || input.query || '')].filter(hasContent);
  }

  if (name.startsWith('mcp__') || name.startsWith('mcp_')) {
    const text = Object.values(input).filter(value => typeof value === 'string').join('\n');
    return [operation('mcp', text)].filter(hasContent);
  }

  return [];
}

/**
 * Read the added lines of each file in an apply_patch patch.
 */
export function parsePatch(patch) {
  const files = [];
  let file = null;

  for (const line of patch.split(/\r?\n/)) {
    const header = /^\*\*\* (Add File|Update File|Delete File|Move to|End Patch)(?:: (.*))?$/.exec(line);
    if (header) {
      const [, action, path] = header;
      if (action === 'Move to') {
        if (file) file.path = path;
      } else {
        file = action === 'Add File' || action === 'Update File' ? { path, added: [] } : null;
        if (file) files.push(file);
      }
    } else if (file && line.startsWith('+')) {
      file.added.push(line.slice(1));
    }
  }

  return files.map(({ path, added }) => operation('file-write', added.join('\n'), path));
}

// ─── Internal ───────────────────────────────────────────────────────────────

/**
 * Claude Code: { file_path, content | new_string }, { notebook_path, new_source }
 * Copilot:     { path, file_text | new_str }
 */
function readFileEdit(input) {
  const content = input.content ?? input.new_string ?? input.new_source ?? input.file_text ?? input.new_str;
  return operation('file-write', content, input.file_path || input.notebook_path || input.path);
}

function operation(context, content, filePath = '') {
  return { context, content: typeof content === 'string' ? content : '', filePath };
}

function hasContent({ content }) {
  return content !== '';
}

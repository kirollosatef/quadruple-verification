/**
 * Review Prompt — Cycle 3 for agents that take the prompt from our Stop hook.
 *
 * Claude Code gets the same sections from the prompt hook in hooks/hooks.json.
 */

const SECTIONS = {
  codeQuality: `=== CODE QUALITY REVIEW ===
Review all code you wrote or modified:
- Any incomplete implementations, stubs, or placeholder logic?
- Functions that log/print but don't implement real logic?
- Missing error handling for failure cases?
- Edge cases not handled (empty inputs, null values, boundaries)?
- Does the code match what was requested, or were parts skipped?
If issues found: fix them before presenting.`,

  security: `=== SECURITY REVIEW ===
Review all code and commands for security risks:
- Hardcoded credentials, API keys, tokens, or passwords?
- Injection vulnerabilities (SQL, command, XSS, template injection)?
- Unsafe deserialization (pickle, yaml.load, eval)?
- Insecure cryptography (MD5/SHA1 for security, JWT none algorithm)?
- Path traversal, SSRF, or prototype pollution risks?
- Overly permissive permissions, CORS, or file access?
Consider context: test files and examples have different risk profiles than production code.
If issues found: fix them before presenting.`,

  research: `=== RESEARCH CLAIMS ===
If you wrote documentation or research content (.md files):
- Are statistical claims (percentages, dollar amounts, growth rates) sourced with URLs?
- Are factual assertions specific (named study, author, year) rather than vague?
- If you have search tools available (Perplexity MCP, WebSearch, or WebFetch), verify key claims now.
- After verifying, add <!-- VERIFIED --> to the file.
- If no search tools are available, flag unverifiable claims clearly.`,

  completeness: `=== COMPLETENESS CHECK ===
- Did you fully implement what was asked, or only describe a plan?
- Any files you mentioned but did not create?
- Any steps you listed but did not execute?
If incomplete: finish the work before presenting.`
};

/**
 * @param {object} config - Merged configuration
 * @returns {string} The review request, or '' when Cycle 3 is turned off
 */
export function getReviewPrompt(config = {}) {
  if (config.cycle3?.enabled === false) return '';

  const sections = Object.entries(SECTIONS)
    .filter(([name]) => config.cycle3?.sections?.[name] !== false)
    .map(([, text]) => text);
  if (sections.length === 0) return '';

  return [
    'Quadruple Verification: you changed files in this session. Review your work before you finish.',
    ...sections,
    'When all checks pass, reply only with: **Verification**: PASS\nWhen you found and fixed issues, briefly say what you fixed.'
  ].join('\n\n');
}

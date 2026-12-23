# Other Agents

The same rules work in more than Claude Code. You need Node.js 18 or later.

## Install

<!-- tabs:start -->

#### **Codex**

```bash
npx @customgpt/claude-quadruple-verification --agent codex
```

Or by hand:

```bash
codex plugin marketplace add kirollosatef/quadruple-verification
codex plugin add quadruple-verification@customgpt-quadruple-verification
```

**Then open Codex, run `/hooks`, and trust the hooks.** Codex skips hooks you have not trusted, and asks again after an update.

#### **Copilot CLI**

```bash
npx @customgpt/claude-quadruple-verification --agent copilot
```

Or by hand:

```bash
copilot plugin marketplace add kirollosatef/quadruple-verification
copilot plugin install quadruple-verification@customgpt-quadruple-verification
```

<!-- tabs:end -->

To remove it, add `--uninstall`.

## What Is Covered

| | Claude Code | Codex | Copilot CLI |
|---|---|---|---|
| File changes | Blocked | Blocked | Blocked |
| Shell commands | Blocked | Blocked | Blocked |
| Web requests | Blocked | Not checked: Codex has no hook for web search | Blocked |
| Research files (Cycle 4) | Blocked | Blocked | Blocked |
| Final review (Cycle 3) | Separate model checks the work | The agent is asked once to review its own work | The agent is asked once to review its own work |
| Audit log | `.claude/quadruple-verify-audit/` | `~/.quadruple-verification/audit/` | `~/.quadruple-verification/audit/` |

Hooks are a safety net, not a wall. An agent can still write a file through a shell command that no rule recognizes, and a hook that takes too long is skipped. Add the [git hook or CI check](guide/git-and-ci.md) to check what is actually committed.

The Copilot cloud agent does not load installed plugins, so use the CI check there.

## Agents Without Support

For any other agent, use the [git hook or CI check](guide/git-and-ci.md).

## Configuration

Use these files, which every agent reads:

| Scope | File |
|-------|------|
| Project | `.quadruple-verification.json` |
| User | `~/.quadruple-verification/config.json` |

The options are the same as in [Configuration](reference/configuration.md).

# Updates

## Turn On Auto-Update

Claude Code only auto-updates third-party marketplaces when you ask it to:

1. In Claude Code, run `/plugin`
2. Open **Marketplaces** and pick `customgpt-quadruple-verification`
3. Turn on auto-update

For a team, the [team setup file](guide/team-setup.md) turns it on for everyone with `"autoUpdate": true`.

## Update by Hand

```bash
claude plugin marketplace update customgpt-quadruple-verification
claude plugin update quadruple-verification@customgpt-quadruple-verification
```

Or run `npx @customgpt/claude-quadruple-verification` again.

## Coming From the Old Plugin Name

Before 2.3.0 the plugin was called `customgpt-claude-quadruple-verification`. Claude Code moves you to `quadruple-verification` when the marketplace updates, and rewrites your settings to match.

If an admin manages your settings, they need to change the name in `enabledPlugins` themselves.

## Check Your Version

```bash
claude plugin list
```

Compare it with the [changelog](https://github.com/kirollosatef/quadruple-verification/blob/master/CHANGELOG.md).

# Git Hooks and CI

The `verify` command runs the same rules without a coding agent. Use it to check every commit or pull request, whoever or whatever wrote the code.

```bash
npx @customgpt/claude-quadruple-verification verify src/app.py     # whole files
npx @customgpt/claude-quadruple-verification verify --staged       # lines you are about to commit
npx @customgpt/claude-quadruple-verification verify --base main    # lines added since a branch or commit
```

`--staged` and `--base` only look at added lines, so old code does not block new work. Research files are checked whole, because their verification tag can sit anywhere in the file.

It reports the first match of each rule in each file.

| Exit code | Meaning |
|-----------|---------|
| `0` | No problems |
| `1` | Problems found |
| `2` | Could not run, for example a missing file or unknown branch |

## Husky

```bash
# .husky/pre-commit
npx @customgpt/claude-quadruple-verification verify --staged
```

## Lefthook

```yaml
# lefthook.yml
pre-commit:
  commands:
    quadruple-verification:
      run: npx @customgpt/claude-quadruple-verification verify --staged
```

## GitHub Actions

```yaml
on: pull_request
jobs:
  verify:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v6
        with:
          fetch-depth: 0
      - run: npx @customgpt/claude-quadruple-verification verify --base "origin/${{ github.base_ref }}"
```

## JSON Output

Add `--json` to read the result from another tool:

```json
{
  "passed": false,
  "violations": [
    {
      "file": "src/app.py",
      "cycle": 2,
      "ruleId": "no-eval",
      "message": "Code uses eval(). ...",
      "line": 3
    }
  ],
  "summary": { "total": 1, "byCycle": { "2": 1 } }
}
```

`line` is missing for research files.

## Turning Rules Off

Put a `.quadruple-verification.json` file in the project root. The Claude Code plugin reads it too:

```json
{
  "disabledRules": ["no-console-log"]
}
```

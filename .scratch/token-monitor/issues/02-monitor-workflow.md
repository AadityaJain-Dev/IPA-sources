# 02: token-check command, workflow and log branch

Status: ready-for-agent
Type: task
Blocked by: 01

Spec: [../spec.md](../spec.md). Uses `src/token-probe.js` from ticket 01. Workflow conventions: `.github/workflows/publish.yml`, [docs/design.md](../../../docs/design.md) *Workflow*.

## What to build

- `node src/cli.js token-check --log-dir <dir>`: reads the last line of `<dir>/token-log.jsonl` (absent file means first run), probes the current token, checks the previous token's file when the token changed, appends one entry from `nextLogEntry` only on a change, and prints one summary line either way (`unchanged since <date>` or `changed: <old> -> <new> after <n> min; old token answered <status>`). Exit code 0 on every outcome, including a failed old-token check; non-zero only when the current token cannot be read. Put the git-free file logic in `src/token-log.js` with tests; the CLI only wires it up. Add the command to the CLI help.
- `.github/workflows/token-monitor.yml`: cron every hour (`17 * * * *`) plus `workflow_dispatch`; `permissions: contents: write`; its own `concurrency` group `token-monitor` with `cancel-in-progress: false`; check out `main`, set up Node from `.nvmrc`, no `npm ci` needed. Fetch the `token-log` branch into `./log` (create an empty orphan branch in the worktree if it does not exist, as `publish.yml` does for `publish`), run `token-check`, append the summary line to `$GITHUB_STEP_SUMMARY`, and commit and push to `token-log` only when `token-log.jsonl` changed. Never touch the `publish` branch.

## Acceptance

- Tests for the log file logic (first run, unchanged, changed, corrupt last line is skipped) and the CLI wiring with a fake fetch.
- The workflow file is valid YAML and a test asserts what matters: separate concurrency group, no write to `publish`, no `npm ci`. `npm test` passes.
- The workflow itself cannot run locally; say so in the report.

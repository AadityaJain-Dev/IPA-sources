# 03: Document the monitor

Status: ready-for-agent
Type: task
Blocked by: 02

Spec: [../spec.md](../spec.md).

## What to build

- [docs/design.md](../../../docs/design.md) *Workflow*: add the monitor as a second workflow (schedule, what it records, the `token-log` branch, never touches `publish`), and the `token-check` command to the CLI list.
- [docs/aggregate-repo.md](../../../docs/aggregate-repo.md): point the fastsign token paragraph at the monitor's log as the place to read the real interval.
- Delete `.scratch/token-monitor/` (spec and tickets) and add an entry to [.scratch/closed.md](../../closed.md) saying what was built and what is deliberately left open (whether old tokens stop working, and whether a token change should trigger `publish.yml`; decide after one or two weeks of log data).

## Acceptance

- Docs match the behaviour of tickets 01 and 02 exactly. `npm test` passes.

# 01 Skeleton: CLI, config loader, test fixture

Status: ready-for-agent
Type: task
Blocked by: none

Spec: [../spec.md](../spec.md) ("Config", "Code and tests").

## Do
- `src/cli.js` with subcommands `build`, `seed`, `seed-upload` (stubs that print "not implemented" until their tickets land) and `--help`.
- `src/config.js`: load and validate `config.json` (required keys, types), with defaults for optional ones; allow overrides for tests.
- `test/fixtures/repo.json`: small hand-made **Aggregate Repo** with several **Sources** (Telegram handle, GitHub repo, host, unknown origin), an **App** with **Variants**, a repeated version, an invalid app, the promo trailer and a `news` ad.
- `node --test` picks up `test/**/*.test.js`.

## Done when
- `npm test` runs real tests (config loading, CLI help) and passes.

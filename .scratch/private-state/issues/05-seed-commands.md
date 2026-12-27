# 05: Seed commands use the Backend

Status: ready-for-agent
Blocked by: ipa-reread/21 (the store becomes a folder of 16 files; 02 and 03 are done)

Spec: [../spec.md](../spec.md), *Access* and *The state files are one list*

Test-first, in `src/seed-upload.js`, `src/cli.js` and `src/config.js`. Lands before [entry-archive/03](../../entry-archive/issues/03-archive-seed-commands.md) (roadmap decision 11).

- **Which Backend.** `BACKEND_REPO` (`owner/name`) comes from the environment; a gitignored `.env` is fine. It is checked like a config value: missing or not `owner/name` stops the command with a clear message. It is never in `config.json`, a log line or a report. The remote URL is `https://github.com/<BACKEND_REPO>.git`, using the user's own git login. Tests pass a local bare repository instead.
- **`seed:download`** (and the merge at the start of `seed`): `pullState` clones or fetches the **Backend** into `.cache/backend`. Then every `STATE_FILES` entry the seed moves is merged into `.cache/_state` by its rule. `hosts.json` and avatars are skipped. `bridges.json` is copied down only, so a local seed can read private feeds (roadmap decision 15). `--no-download` still skips all of it.
- **`seed:upload`**: pull `.cache/backend`, merge every file the seed moves from `.cache/_state` into it by its rule, then `pushState`.
  - It keeps its refusal while IPAs were never attempted (`--force` overrides).
  - It refuses when the **Backend** has no `variants.json` yet: the **Backend** is filled from `publish` first (step 06).
  - It never uploads `hosts.json`, avatars or `bridges.json`.
- The old code that read and wrote `publish/_state` goes.
- `docs/design.md` *Local seed run* and *Commands* updated.
- Touches `src/cli.js` and `src/seed-upload.js`: see the roadmap's shared-files table.

**Acceptance**

- Tests with local bare repositories: download merges by rule into `.cache/_state`; upload pushes; `hosts.json` and avatars never leave or enter the machine; `bridges.json` comes down but is never uploaded; upload refuses an unfilled **Backend**; a missing or malformed `BACKEND_REPO` gives the message and no git call.

## Comments

- Built 2026-12-27. One reading of **Acceptance** to check: `.cache/backend` is a full clone, so the **Backend**'s `hosts.json` and avatars are on disk inside it. The seed commands never copy them into `.cache/_state` or out of it, and never change them in the **Backend**.

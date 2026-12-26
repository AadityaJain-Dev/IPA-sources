# 05: Seed commands use the data repository

Status: ready-for-agent
Blocked by: 02, 03

Spec: [../spec.md](../spec.md)

Test-first, in `src/seed-upload.js` and `src/cli.js`.

- `seed:download` (and the merge at the start of `seed`) pulls from the data repository with the user's own git login. `--no-download` still skips it.
- `seed:upload` pushes the facts store and every pass store with `pushState`. It keeps its refusal while IPAs were never attempted (`--force` overrides). It never uploads `hosts.json`.
- The data repository's URL lives in `config.json` (`dataRepo`).
- `docs/design.md` *Local seed run* updated.

**Acceptance**

- Tests with local bare repositories: download merges, upload pushes, `hosts.json` never leaves the machine.

## Comments

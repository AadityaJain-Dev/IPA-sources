# 02: A `--state` folder for every command

Status: ready-for-agent
Blocked by: nothing

Spec: [../spec.md](../spec.md), *A missing registry stops the build*

Test-first, in `src/cli.js` and `src/pipeline.js`.

- `build` and `seed` take `--state <dir>`: where the facts store, `variants.json`, avatars, `hosts.json` and pass stores are read and written.
  - Default for `build`: `<out>/_state`, which is today's behaviour, so nothing changes until step 04.
  - Default for `seed`: `.cache/_state`, as today.
- `build` writes nothing under `<out>/_state` when `--state` points elsewhere.
- `build` refuses to run, with a clear message and exit 1, when the state folder has no `variants.json` but `<out>/site/index.json` exists. A first build into an empty `<out>` still works.
- `docs/design.md` *Commands* lists `--state` for `build` and `seed`. Don't mention the **Backend** yet (roadmap decision 12).
- Touches `src/cli.js`, as does step 03: see the roadmap's shared-files table.

**Acceptance**

- Tests: default paths unchanged; a custom `--state` folder is used for every state file; `<out>` gets only `site/` and `wrangler.jsonc` then; a build with no `variants.json` and an existing `site/index.json` stops before reading any IPA; a first build into an empty folder runs.

## Comments

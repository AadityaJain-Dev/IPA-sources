# 02: A `--state` folder for every command

Status: ready-for-agent
Blocked by: nothing

Spec: [../spec.md](../spec.md)

Test-first, in `src/cli.js` and `src/pipeline.js`.

- `build` and `seed` take `--state <dir>`: where the facts store, `variants.json`, avatars, `hosts.json` and pass stores are read and written.
  - Default for `build`: `<out>/_state`, which is today's behaviour, so nothing changes until step 04.
  - Default for `seed`: `.cache/_state`, as today.
- `build` writes nothing under `<out>/_state` when `--state` points elsewhere.

**Acceptance**

- Tests: default paths unchanged; a custom `--state` folder is used for every state file; `<out>` gets only `site/` and `wrangler.jsonc` then.

## Comments

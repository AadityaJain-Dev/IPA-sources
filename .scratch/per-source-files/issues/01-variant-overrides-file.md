# 01: Move variantOverrides to its own file

Status: ready-for-agent
Blocked by: nothing

Spec: [../spec.md](../spec.md)

Test-first.

- `variant-overrides.json` at the root holds the list that is `variantOverrides` in `sources.json` today (`[]`). `src/pipeline.js` reads it from there.
- A missing `variant-overrides.json` means no overrides. Invalid content fails as today (`validateOverrides`).
- Remove `variantOverrides` from `sources.json` and from `loadSources`' result.
- Update `docs/design.md` (*Variants*, the manual overrides paragraph).

**Acceptance**

- `npm test` passes, and a trial build (`npm run build -- --out .cache/trial --budget 0`) writes the same files as before.

## Comments

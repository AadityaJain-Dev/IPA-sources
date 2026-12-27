# 01: Move variantOverrides to its own file

Status: ready-for-agent
Blocked by: nothing

Spec: [../spec.md](../spec.md)

Test-first.

- `variant-overrides.json` at the root holds the list that is `variantOverrides` in `sources.json` today (`[]`).
- `src/cli.js` (the `build` command, where it reads `sources.json`, about line 110) also reads `variant-overrides.json` and passes it to `runBuild` as `variantOverrides`. A missing file means `[]`.
- `runBuild` in `src/pipeline.js` takes `variantOverrides` (default `[]`) and passes it to `validateOverrides` instead of `sources.variantOverrides`. Invalid content fails as today.
- `loadSources` in `src/sources.js` no longer returns `variantOverrides`, and fails on a `sources.json` that still has the key, naming `variant-overrides.json`.
- Remove the key from `sources.json`, from `scripts/bootstrap-sources.js`'s draft, and from the fixture in `test/sources.test.js`. Fix the comment on `validateOverrides` in `src/variants.js`.
- `docs/design.md` (*Variants*, the manual overrides paragraph): overrides live in `variant-overrides.json`.

**Acceptance**

- `npm test` passes, with new tests that: a `variantOverrides` passed to `runBuild` merges two **Fingerprints** as before; a missing `variant-overrides.json` gives no overrides; a `sources.json` with `variantOverrides` fails with a message naming `variant-overrides.json`.
- A trial build (`npm run build -- --out .cache/trial --budget 0`) writes the same files, byte for byte, as before the change.

## Comments

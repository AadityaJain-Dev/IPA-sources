# 02: One file per Source

Status: ready-for-agent

Spec: [../spec.md](../spec.md), Design part 4 and decision 15. Needs ticket 01 (so the guides exist to update). Test-first.

## What to build

- Move each of the 40 records in `sources.json` to `sources/<slug>.json`, unchanged. Slugs stay exactly as they are.
- Move `variantOverrides` to `variant-overrides.json` at the root (an override can name a **Developer Source**, which has no file).
- The loader in `src/sources.js` reads the folder: one record per file, the file name equal to the `slug` (rejected otherwise), every existing check kept (slug format, reserved `github-` and `unclassified`, no slug twice, one owner per **Download Origin** rule, `iconFrom` forms).
- Update `src/cli.js`, `src/pipeline.js`, `scripts/check-icons.js`, `scripts/bootstrap-sources.js` (writes one file per **Source**) and the tests that read `sources.json`.
- Delete `sources.json`.
- Update `docs/design.md` (*Sources*, *Source icons*, *Variants*), `README.md` (*Repository layout*) and both contribution guides in the same change.

## Acceptance

- A build from the folder writes the same **Source Files**, `index.json` and site, byte for byte, as a build from the old `sources.json`. Compare with `npm run build -- --out .cache/trial --budget 0` before and after.
- A file whose name differs from its slug, or a slug used by two files, fails with a clear error.
- The icon provenance test still passes: every icon belongs to a **Source** file with an `iconFrom`.

## Comments

# Per-Source files: one file per Source instead of one sources.json

Status: needs-triage

Written 2026-12-22 (from contributed-sources, ticket 02). Part of the [roadmap](../roadmap.md). Vocabulary: [GLOSSARY.md](../../GLOSSARY.md).

## Goal

Every hand-written **Source** lives in its own file, `sources/<slug>.json`. A pull request that adds a **Source** then adds one file and its icon, and two such pull requests never conflict.

## What is true today

- `sources.json` holds all 40 hand-written **Sources** in one `sources` array, plus `variantOverrides` (empty today).
- An override names a **Source** by slug, and that **Source** may be a **Developer Source**, which has no record in `sources.json`.
- `src/sources.js` loads and checks it. `src/cli.js`, `src/pipeline.js`, `scripts/check-icons.js`, `scripts/bootstrap-sources.js` and the tests read the file.

## Design

- `sources/<slug>.json` holds one record with today's fields: `slug`, `name`, `kind`, `match`, and optional `website`, `iconURL`, `iconFrom`. Nothing else changes: the same slugs, the same rules.
- The file name must equal its `slug`. A mismatch, a slug in two files, or a file that is not JSON stops the build with the file's name in the message.
- Every existing check stays: slug format, the reserved `github-` prefix and `unclassified`, `kind`, at least one `match` rule, one **Source** per **Download Origin** rule, the `iconFrom` forms.
- The order of **Sources** no longer comes from the file. Wherever order matters (the first matching rule, ties), sort by slug, and confirm the output does not change.
- `variantOverrides` moves to `variant-overrides.json` at the root, unchanged in shape, edited by the maintainer only.
- `sources.json` is deleted. `scripts/bootstrap-sources.js` writes one file per **Source**.

## Non-goals

- No new fields. Where **Entries** are read from is `upstreams/`, in [collect-step](../collect-step/spec.md).
- No change to any slug, rule or icon.

## Rules this must keep

- Never change a published identity. The output must be byte-identical before and after.

## Steps

| # | Step | Blocked by | Status |
| --- | --- | --- | --- |
| 01 | [Move variantOverrides to its own file](issues/01-variant-overrides-file.md) | nothing | ready-for-agent |
| 02 | [Load Sources from sources/](issues/02-sources-folder.md) | 01 | ready-for-agent |

# 02 Fetch the Aggregate Repo, sanity check, clean Entries

Status: ready-for-agent
Type: task
Blocked by: 01

Spec: "Pipeline" steps 1–3.

## Do
- Fetch `aggregateURL` (injectable `fetch`), parse, validate shape (`apps` array, each **Entry** an object).
- Sanity check: stop if fetch/parse fails or the **Entry** count is below `minEntryRatio` × previous count (from the previous `index.json`, if any).
- Clean: drop `news`; apply `stripDescriptionPatterns` to **Entry** descriptions (top-level and in `versions[]`).

## Done when
- Unit tests cover: good input, bad JSON, missing `apps`, shrink below ratio, first run without a previous count, promo stripped but **Source** text kept.

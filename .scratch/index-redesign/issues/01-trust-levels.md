# 01 Trust levels and page data

Status: resolved
Type: task
Blocked by: none

Spec: [../spec.md](../spec.md), "Trust levels" and "Build" (the `index.json` fields).

## Do
- `trust.json` at the root with every hand-picked Source in `sources.json` listed as `trusted`.
- Load and validate it as the spec says; each `index.json` record gains `trust`, the caution reason and the published icon path (relative to the site root).
- Update `.scratch/source-splitter/spec.md` for the new file and fields.

## Done when
- `npm test` passes, with tests for the defaults, the rejected cases and the new fields.
- The page itself is unchanged (ticket 03 redesigns it).

## Comments

`trust.json` lists the hand-picked Sources as `trusted`; `src/trust.js` loads and validates it, and `index.json` carries `trust`, `cautionReason` and `icon`. The Trust Level names, order and badges are declared in `src/page/logic.js`.

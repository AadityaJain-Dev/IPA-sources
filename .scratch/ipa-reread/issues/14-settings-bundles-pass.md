# 14: Settings bundles pass

Status: ready-for-agent
Blocked by: 02, 04, 06, 12, 19

Spec: [../spec.md](../spec.md), *Separate passes*

A pass (`src/settings-pass.js`), test-first. Store: `_state/settings-bundles.jsonl`, keyed by the bundle's `Root.plist` `crc32:size`, or, without one, by its English `.strings` files' `crc32:size` values joined in path order. Registered through step 12.

- For each distinct **Settings Bundle**, read its `Root.plist` (if any) and its `en.lproj` (or `Base.lproj`) `.strings` files with `readZipEntry` (step 19). Keep `features` via `settingsLabels` when there is a `Root.plist`, else via `featureLabelsFromStrings` (step 06; decision 28), and `checkedAt`.
- Child panes the bundle holds are followed, depth-capped.
- `docs/design.md` *IPA inspection* (the pass and its store) updated.

**Acceptance**

- Tests with a fake reader cover: a bundle with `Root.plist` and English strings, with `Root.plist` and no strings, with strings and no `Root.plist` (features from the strings), with neither, and with child panes past the depth cap.

## Comments

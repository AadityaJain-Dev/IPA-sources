# 14: Settings bundles pass

Status: ready-for-agent
Blocked by: 02, 04, 06, 12, 19

Spec: [../spec.md](../spec.md), *Separate passes*

A pass (`src/settings-pass.js`), test-first. Store: `_state/settings-bundles.jsonl`, keyed by the `Root.plist`'s `crc32:size`, registered through step 12.

- For each distinct **Settings Bundle** `Root.plist`, read it plus the bundle's `en.lproj` (or `Base.lproj`) `.strings` files with `readZipEntry` (step 19). Keep `features` via `settingsLabels`, and `checkedAt`.
- Child panes the bundle holds are followed, depth-capped.
- `docs/design.md` *IPA inspection* (the pass and its store) updated.

**Acceptance**

- Tests with a fake reader cover: a bundle with English strings, without strings, without `Root.plist`, and with child panes past the depth cap.

## Comments

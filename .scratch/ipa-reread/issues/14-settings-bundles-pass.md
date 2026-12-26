# 14: Settings bundles pass

Status: ready-for-agent
Blocked by: 02, 04, 06, 12

Spec: [../spec.md](../spec.md), *Separate passes*

A pass (`src/settings-pass.js`), test-first. Store: `_state/settings-bundles.jsonl`, keyed by the `Root.plist`'s `crc32:size`.

- For each distinct `*.bundle/Root.plist`, read it plus the bundle's `en.lproj` (or `Base.lproj`) `.strings` files. Keep `features` via `settingsLabels`.
- Child panes the bundle holds are followed, depth-capped.

**Acceptance**

- Tests with a fake reader cover: a bundle with English strings, without strings, without `Root.plist`, and with child panes.

## Comments

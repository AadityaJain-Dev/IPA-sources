# 08: Settings bundles to feature lists

Status: ready-for-agent
Blocked by: 02, 04

Spec: [../spec.md](../spec.md), *Separate passes*

Test-first.

- For each distinct `*.bundle/Root.plist` key (CRC32, size) with no record, read it once. Keep the setting labels (`items[].label`, recursing into child panes the bundle itself holds, depth-capped).
- When a label is a key, look it up in the bundle's `en.lproj/*.strings` (or `Base.lproj`). That needs a small old-style `.strings` parser (UTF-8 and UTF-16, comments, escapes) in `src/plist.js` or its own module.
- Store per bundle key: `features` (cleaned labels: no group titles, no empty strings, no duplicates).
- **Settings Bundle** added to `GLOSSARY.md`.

**Acceptance**

- Tests cover: a PreferenceLoader `Root.plist`, labels as keys with English strings, UTF-16 strings, a bundle without `Root.plist`, child panes, oversized input.

## Comments

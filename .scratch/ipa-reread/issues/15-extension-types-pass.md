# 15: Extension types pass

Status: ready-for-agent
Blocked by: 04, 08, 12

Spec: [../spec.md](../spec.md), *Separate passes*

A pass (`src/extension-pass.js`), test-first. Store: `_state/extension-types.json`, keyed (real bundle ID, extension folder name).

- For each pair with no entry, read that extension's `Info.plist` once from the newest verified build holding it. Keep `NSExtensionPointIdentifier` and its `extensionLabel`.

**Acceptance**

- Tests cover: a new pair, a known pair skipped, a broken plist retried later.

## Comments

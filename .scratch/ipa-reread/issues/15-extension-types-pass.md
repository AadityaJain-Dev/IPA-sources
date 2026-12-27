# 15: Extension types pass

Status: ready-for-agent
Blocked by: 04, 08, 12, 19

Spec: [../spec.md](../spec.md), *Separate passes*

A pass (`src/extension-pass.js`), test-first. Store: `_state/extension-types.json`, keyed (real bundle ID, extension folder name), registered through step 12.

- For each pair with no entry, read that extension's `Info.plist` once from the newest verified build holding it (`readZipEntry`, step 19). Keep `NSExtensionPointIdentifier`, its `extensionLabel`, and `checkedAt`.
- `docs/design.md` *IPA inspection* (the pass and its store) updated.

**Acceptance**

- Tests cover: a new pair, a known pair skipped, a broken plist retried later.

## Comments

# 06: Strings files and settings labels

Status: ready-for-agent
Blocked by: nothing

Spec: [../spec.md](../spec.md), *Separate passes*, settings bundles

Pure modules, test-first, with no network: `src/strings-file.js` and `src/settings-bundle.js`. Step 14 wires them in.

- `parseStringsFile(buffer)`: old-style `.strings` (`"key" = "value";`), UTF-8 or UTF-16 with or without a BOM, comments and escapes. A binary or XML plist `.strings` goes through `src/plist.js`. Output is capped in size.
- `settingsLabels(rootPlist, strings)`: the labels of a PreferenceLoader-style `Root.plist` (`items[].label`), translated through the English strings when a label is a key. Group titles, empty strings and duplicates are dropped. Output: an ordered list.
- **Settings Bundle** added to `GLOSSARY.md`: a `*.bundle` folder in the app holding a tweak's settings screen (`Root.plist`), which gives the feature list. `docs/design.md` *Code and tests* lists the two modules.

**Acceptance**

- Tests cover: UTF-8, UTF-16 LE and BE, comments, escapes, a key with no translation, group cells, oversized input.

## Comments

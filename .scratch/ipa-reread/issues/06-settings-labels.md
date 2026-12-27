# 06: Strings files and settings labels

Status: ready-for-agent
Blocked by: nothing

Spec: [../spec.md](../spec.md), *Separate passes*, settings bundles

Pure modules, test-first, with no network: `src/strings-file.js` and `src/settings-bundle.js`. Step 14 wires them in.

- `parseStringsFile(buffer)`: old-style `.strings` (`"key" = "value";`), UTF-8 or UTF-16 with or without a BOM, comments and escapes. A binary or XML plist `.strings` goes through `src/plist.js`. Output is capped in size.
- `settingsLabels(rootPlist, strings)`: the labels of a PreferenceLoader-style `Root.plist` (`items[].label`), translated through the English strings when a label is a key. Group titles, empty strings and duplicates are dropped. Output: an ordered list.
- `featureLabelsFromStrings(strings)`: for a tweak's own bundle with **no** `Root.plist` (most tweaks: step 02 found `YTLite.bundle` and `YouPiP.bundle` with English `.strings` only; decision 28). It keeps the values that read as feature names: short (at most 6 words), no ending `.`, `?` or `!`, no format placeholders (`%@`, `%d`), and not common interface words (`OK`, `Cancel`, `Done`, `Settings`, `Error`… a small list in the module). Output: an ordered, de-duplicated list in the file's order. The heuristic is tested on hand-written fixtures modelled on real tweak strings (keys such as `BACKGROUND_PLAYBACK` = `"Background playback"`, mixed with alerts, sentences and `%@` messages); step 14 checks it on real bundles.
- **Settings Bundle** added to `GLOSSARY.md`: a tweak's own `*.bundle` folder in the app, holding its settings screen (`Root.plist`) or its English strings, which give the feature list. `docs/design.md` *Code and tests* lists the two modules.

**Acceptance**

- Tests cover: UTF-8, UTF-16 LE and BE, comments, escapes, a key with no translation, group cells, oversized input.
- `featureLabelsFromStrings` keeps feature names and drops sentences, placeholders and interface words, on a fixture that mixes all of them.

## Comments

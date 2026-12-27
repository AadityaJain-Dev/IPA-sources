# 01: Key app icons by Fingerprint, and count Shared Bundle IDs

Status: ready-for-agent

Spec: [../spec.md](../spec.md). Read `docs/design.md`, *App icons pass* and *Source File format* (`iconURL`), before starting.

## Part A: the icon key and file names

Today (`src/icon-pass.js`):

- `appIconsPass.keys(builds)` gives one key per real bundle ID: `facts.bundleID`.
- `read()` stores the PNG as `app-icons/<iconFileName(bundleID)>`.
- `openAppIcons().urlFor(bundleID)` looks it up by bundle ID.
- `src/source-file.js` asks for `context.appIcon(newest.build.bundleID)` when an **Entry** gives no icon.

Change it to this:

1. **Key.** Each item's key is `<bundleID>|<Fingerprint key>`. The Fingerprint key is what `fingerprintOf(facts, config.ignoredLibraries).key` gives (`src/variants.js`), so it matches the **Variant** grouping exactly.
   - The pass needs `ignoredLibraries` to compute it. Give the pass what it needs without breaking the pass interface for the other passes, for example a second argument to `keys`, or a pass made from the config.
   - A change to `ignoredLibraries` changes keys, and their icons are then read again. That is fine; say so in `design.md`.
   - Keep the rest of `keys()` as it is: the newest build per key decides `wanted`, and up to 8 places per key.
2. **File name.** Name the stored file after the picture it came from: `<crc32>-<size>.png`, using the CRC32 and uncompressed size that the zip's file list gives for the PNG chosen in `candidates()`. If the first candidate fails to convert and the second is used, the name comes from the second.
   - Two keys whose pictures are the same file share one stored PNG. The conversion is deterministic, so the same source picture gives the same output.
   - An existing file of that name is not written again.
   - The zip entries that `candidates()` walks already carry `crc32` (`src/zip.js`, `parseCentralDirectory`).
3. **Record.** It stays `{ file, url, iconFiles }`, with `file` as the new name. The rule "a newer build without a picture keeps the one an older build gave" stays, per key.
4. **Lookup.**
   - `openAppIcons().urlFor(bundleID, fingerprintKey)`, and `publish()` takes the same pairs.
   - `source-file.js` passes the Fingerprint of the **Variant**'s newest verified build. A **Variant** that has no verified build (an unread or provisional **Variant**) gets no stored icon.
   - The published path is `<baseURL>/app-icons/<crc32>-<size>.png`.
5. **Moving over, with no seed needed.**
   - Records under the old bundle-ID keys are never asked for again. When the store is written, drop records whose key has no `|`.
   - Files in the state folder's `app-icons/` that no record names are deleted at the same point, so the **Backend** doesn't keep the old bundle-ID files. Do this in one place, the pass store's compaction or the build, and test it.
   - The daily run reads the new keys within `config.passes.appIcons.maxPerRun`. Nothing published uses a stored icon today, so no app loses its icon while that happens.
6. **Unchanged:** a **Source**'s own icon is never replaced, the CgBI conversion and size limits, and the at-most-3-pictures-per-IPA rule.

## Part B: count Shared Bundle IDs in the run report

1. While `runBuild` writes each **Source File** (`src/pipeline.js`, the loop over `orderedSources`), collect, for every published app: its `bundleIdentifier`, its **Source**'s slug, and the Fingerprint key of its **Variant** (`null` when unverified).
2. A **Shared Bundle ID** is a `bundleIdentifier` that apps in more than one **Source File** publish. Count:
   - how many there are, and how many apps they cover
   - how many of them carry two or more different non-null Fingerprint keys (different tweaks under one ID)
3. Add a `## Shared Bundle IDs` section to the run report (`src/site.js`):
   - one line with the three numbers above
   - then the 20 with the most **Source Files**, each as `` `<bundle ID>`: <n> Source Files, <m> Fingerprints ``, ties sorted by bundle ID
4. Report only. `index.json`, the page and the **Source Files** don't change.

## Docs

`docs/design.md`, in the same change:

- *App icons pass*: the key, the file name, and moving over.
- *Source File format* (`iconURL`): the stored icon is looked up by the newest verified build's bundle ID and Fingerprint.
- The run report: the new section.
- The *Backend* listing: `app-icons/` holds files named `<crc32>-<size>.png`.

## Acceptance criteria

1. Two builds share a bundle ID but have different Fingerprints and icons: they get two records and two files. Each Source File's app without its own icon gets its own picture.
2. Two builds in different **Sources** share a bundle ID, Fingerprint and icon: one record and one file.
3. Two keys with byte-identical source pictures share one stored file, which is written once.
4. A state folder with old bundle-ID records and files: after a run, those records and files are gone, and the new keys are read within the pass budget.
5. A **Variant** without a verified build gets no stored icon, and its app is left out only if it has no icon at all, as today.
6. The run report lists Shared Bundle IDs with the right counts on a fixture with three Sources: one ID in all three with two Fingerprints, one ID in two with the same Fingerprint, and one ID in one Source only (not counted).
7. `npm test` passes, with tests for each point above.

## Comments

# Closed: built or rejected

Check here before proposing a feature. When a spec or ticket is built or rejected, delete it and add one line: what it was, the date and, if rejected, why. The behaviour belongs in [docs/design.md](../docs/design.md), and the full text stays in git history.

## Built

- Source splitter, index page redesign, Source icons (2026-12-22).
- Seed merges the Backend's facts first; token monitor (2026-12-26). Still open for the token monitor, to decide after a week or two of log data: whether old tokens stop working, whether a change should trigger `publish.yml`, and whether Stores cache Source Files longer than a token lives.
- Private state in the Backend (2026-12-27).
- IPA re-read: richer facts, the four passes, the new Facts Summary, split seed (2026-12-27 to 28). The re-read ran and no Variant ID changed.
- Entry archive, the Collector step, the Feed Collector and the first feeds, "Not updated since" (2026-12-27 to 28). CyPwn refused GitHub's runner once and is on watch for three publish runs.
- Contributing guides, templates, PR tests, Wanted Lists, `source:check`, `variant-overrides.json` (2026-12-28).
- App Store lookup, categories, screenshots, tints and Source descriptions (2026-12-28).

Still to check in real use: the Source File tint and description in a Store; the CI-only parts (issue forms, `test.yml`).

## Known limits, accepted

- Archived builds whose link dies stay listed, since a read IPA is never requested again.
- Builds of one tweak with different icons share the newest build's icon.
- Interlaced PNG icons give no tint.

## Moved out

- BariStore fixes (2026-12-28): to the maintainer's BariStore fork, in `.scratch/ipa-sources-fixes/`.

## Rejected

- **Filtering by age, iOS version or device.** Builds are labelled, not dropped.
- **Minified Source Files.** Pretty-printed JSON is only about 6% larger after gzip.
- **Per-device Source Files**, 2026-12-22. 0.15% of builds lack iPhone support, and those are already labelled.
- **`appPermissions` in Source Files**, 2026-12-27. It needs entitlements from the whole main program, not worth the download; without them AltStore's alert stays anyway, and an empty usage description would make AltStore and SideStore reject the whole file. See [store-compatibility.md](../docs/store-compatibility.md).
- **Per-Source files in `sources/`**, 2026-12-27. A feed is one line in `feeds.json`.
- **Contributors adding GitHub repositories, Telegram channels or websites**, and **Upstream kinds** for them, 2026-12-27. Only feeds; the rest goes on a Wanted List.
- **A Bridge approval list and "mirrored by" labels**, 2026-12-27.
- **A maintainer-written `tweaks.json`**, 2026-12-27. Tweak names are automatic.
- **Matching apps with a changed bundle ID to the App Store**, 2026-12-28. About 60 of 1,467 builds, with some wrong matches.
- **Rewriting the `publish` history without `_state`**, 2026-12-28. It would lose the history of the published files.
- **Reading LZMA-packed zip entries**, 2026-12-28. Needs a new package for 44 of 16,588 IPAs.
- **Keying app icons by CRC32 alone**, 2026-12-28. Needs a new Facts version and another full read.
- **Showing feature names, tweak updates and extensions in the Facts Summary**, 2026-12-28. Removed; the passes still run for the website. Filter emails, links and handles if feature names are ever shown again.

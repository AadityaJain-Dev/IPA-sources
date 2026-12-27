# 01: A merged app shows each version's own source fields

Status: ready-for-agent

Work in BariStore (`../BariStore`), not in this repository. Read [the spec](../spec.md) first: it has BariStore's rules for the change.

## Problem

BariStore folds every app with the same JSON `bundleIdentifier` into one card, across all the user's sources, with one version per source. Many sources list different tweaks of the same app under its real bundle ID. Our own **Source Files** publish `com.burbn.instagram` in 15 sources: RyukGram, Regram, Beegram, Theta and others. Across our files, 373 bundle IDs are shared by 909 apps.

Today the card takes almost everything from the first source in the user's list. The version the page opens on comes from a different rule:

- `baristore/store.py`, `_build()`: the first source's app becomes the card (`merged[app["key"]] = dict(app, ...)`). Later sources only add their versions, plus `icon`, `screenshots` and `category` when the card has none. So the card's `name`, `developer`, `subtitle`, `description` and `tint` are always the first source's. Its `icon`, `screenshots` and `category` are the first source's that has them.
- `baristore/page/store.js`, `defaultVersion(a)`: the page opens on the newest-dated stable version from **any** source.
- `VIEWS.app`: the title is the version's own (`v.app_name || a.name`), and the notes are the version's own (`v.notes`). But the description, icon, screenshots, developer and subtitle are the card's.

Result, seen on a device: with Fouad Raheb's source above ipavault's, the Instagram card opens on ipavault's RyukGram 460.0.0, the newest. It shows RyukGram's name, but Regram's description, icon and screenshots. A user reads one tweak's feature list and installs another.

Updates are already right: `app.py`, `offer()` matches an installed copy to the same source and channel (`origin`, `channel`). Keep that.

## What to build

Keep one card per key and one version per source. Make every field the user sees follow the source of the version on screen.

1. **Keep each source's app fields with its version.** When `_build()` merges, keep for each version the fields its own source gave for the app: `name`, `developer`, `subtitle`, `description`, `icon`, `tint`, `screenshots`, `category`. The data shape is the agent's choice, for example one dict per source keyed by `source_url`. The app-level fields stay as they are, so nothing else that reads the catalog breaks.
2. **App page.** The description, icon, screenshots, developer, subtitle, tint and title all come from the source of the selected version. If that source gave no value, fall back to the card's. Picking another version in the version picker switches them all at once.
3. **Card in lists** (Featured, search, categories, a source's apps): show the fields of the version the page would open on, so the card and the page agree.
4. **Which version the page opens on.**
   - If the app is installed from BariStore, open on the installed copy's own offer: the same source and channel, as `offer()` finds it.
   - Opened from a source's own app list (`openApp(key, version)` with that source's version), open on that version. Today's rule already does this.
   - Otherwise keep today's rule: the newest stable version by date.
5. **Category shelves.** A merged app is listed under the category of the version it opens on. It is not listed twice.
6. **Search** keeps matching every source's name, as it already does with `app_name`, and also each source's developer and subtitle.
7. **Unchanged:**
   - an app that only one source lists looks and behaves exactly as before
   - BariStore's own source keeps its `baristore` key and identifier rules
   - modules are untouched
   - updates and the "installed" badge still match on `store_key` + source + channel
8. **Older data.** A `catalog.json` cached by the previous version has no per-version fields. Fall back to the app-level ones until the next refresh, with no error and no migration.

## Acceptance criteria

1. Two test sources, A above B, both list `com.example.app`. A has "Tweak A" 1.0, with description "Alpha", icon A and screenshots A. B has "Tweak B" 2.0 with "Beta", icon B and screenshots B. The card shows Tweak B and icon B, because the page opens on the newer 2.0. The page shows "Beta", icon B and screenshots B.
2. Picking A's version in the picker shows "Tweak A", "Alpha", icon A and screenshots A. Picking B's again switches back.
3. With Tweak A installed from source A, the page opens on A's version and the card shows A's fields. The updates list offers only A's newer versions, never B's 2.0. Add a test that guards this.
4. If B gives no screenshots, B's version shows A's screenshots (the card's), not an empty gallery.
5. An app listed by one source only renders exactly as before.
6. After updating from 1.7.2 with a cached catalog, the store opens without errors and shows per-source fields after the next refresh.
7. Real data: add `https://ipa-sources.aadityajain.dev/sources/fouad-raheb.json` and then `https://ipa-sources.aadityajain.dev/sources/ipavault.json`. The Instagram card's RyukGram version shows RyukGram's description, which starts with "• Tweaks: NoPluginsPatch, RyukGram". The Regram version shows Regram's.
8. Tests in `tests/test_store.py`, or a new `tests/test_*.py`, cover the merge: per-version fields, the fallback, and one source only. The page is checked in Chromium (light and dark, 390 px and 1180 px, Arabic).

## Out of scope

- Splitting a merged card into separate apps. BariStore can't tell a different tweak from the same app offered twice, and both share one key.
- Reading more than the first entry of `versions[]`: that is [03](03-version-history.md).

## Comments

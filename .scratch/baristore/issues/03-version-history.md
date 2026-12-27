# 03: Read every version a source lists, not just the first

Status: ready-for-agent

Work in BariStore (`../BariStore`), not in this repository. Read [the spec](../spec.md) first: it has BariStore's rules for the change. This was rejected on 2026-12-22 as "a change to another project". It was reopened on 2026-12-28, now that the maintainer fixes BariStore in a fork.

## Problem

An AltSource app lists its builds in `versions[]`, newest first. BariStore reads only the first: `baristore/store.py`, `parse_source()`:

```python
versions = [version(v, "") for v in _list(a, "versions")[:1]]
```

So an older build can't be installed from BariStore, even though the source still lists it. Our **Source Files** keep every build of a **Variant**: about 16,500 versions in 4,744 apps. People go back to an older build when the newest one breaks a feature, needs a newer iOS, or is a "No Plugins" build that their signing setup can't take.

Two other places assume one version per source:

- `_build()` merges a later source's versions only when none with the same `source_url` and `channel` is already there. With several versions per source, all but the first would be dropped.
- `app.py`, `offer()` takes the first version of the installed copy's source and channel as the one to compare for updates. That only works while the list holds just the newest.

## What to build

1. **Parse all of `versions[]`**, in the source's order. A version without a download URL is skipped, as today. A version that repeats an earlier one of the same app (same `version` and `downloadURL`) is skipped. Choose a cap for very long lists, so a huge source can't bloat `catalog.json`, and say in the PR which cap you chose and why.
2. **Merge without dropping.** In `_build()`, a version is a duplicate only when its source, channel, version and download URL match one already there. The offer's identity is already that (`offer_id()`).
3. **Updates use the newest.** `offer()` compares the installed copy with the newest version that its source and channel list (by `store.newer`, or by the source's order, which is newest first), never with an older one. Installing an older build and then seeing an update to the newest from the same source is correct.
4. **Refresh gets better for free.** `listed_same()` / `same_version()` can now find an installed older version that the source still lists, so a cleared IPA of an older build is downloaded again instead of answering "no longer in its source". Check this and add a test.
5. **Version picker.** "Choose a version" lists every version, grouped by source in the user's source order, newest first within a source. Each row already shows its source, date and size. The page still opens on the version `defaultVersion()` picks; older builds never become the default. With [01](01-merged-app-fields.md) built, an older version shows its own source's fields.
6. **`releaseChannels`** keep working as today. Where a source gives `versions[]`, its tracks' releases are offered beside them.
7. **Older data.** A cached `catalog.json` from 1.7.2 has one version per source. It is replaced at the next refresh, with no error before that.

## Acceptance criteria

1. A test source whose app lists 3.0, 2.0 and 1.0: the picker shows all three, newest first, and the page opens on 3.0.
2. Installing 2.0 works. Its updates offer 3.0 from the same source, and never 1.0.
3. Two sources listing the same bundle ID, each with several versions: every version of both appears, grouped by source in the user's order. None is dropped, and none appears twice.
4. A cleared IPA of an installed 2.0 is downloaded again by a refresh while the source still lists 2.0.
5. A source with a very long list stays within the cap, and the store stays responsive with all of our Source Files imported (448 sources).
6. Tests in `tests/test_store.py` (parsing, cap, merge and dedup), and for `offer()` and refresh where they live. The page is checked in Chromium: the picker with many versions, light and dark, Arabic, 390 px and 1180 px.

## Comments

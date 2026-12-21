# BariStore: read all of `versions[]` and offer older versions

Status: needs-triage

Separate from this repo's pipeline. A possible PR to https://github.com/barismd/BariStore, parked for later.

## Problem

BariStore only ever reads the first version of an app in a source. Older versions listed in a source's `versions[]` can never be seen or installed, even when the source deliberately publishes them (as this repo's full Source Files do).

## What BariStore does today (main branch, read 2026-12-21)

- `baristore/store.py`, `parse_source()`: takes `versions[:1]`, so only the first entry of `versions[]` is kept.
- `parse_source()` does no dedup: one app dict per `apps[]` entry, keyed by `bundleIdentifier` (`"key": ... or bundle_id`).
- `build()` / `_build()` merges apps by key in source order. A later version is added only if
  `not any(x["source_url"] == v["source_url"] and x["channel"] == v["channel"] for x in existing["versions"])`,
  so a second entry with the same bundle ID from the same source is dropped (first wins, file order, not newest).
- Same bundle ID from two different sources: one catalog app, one version per source; the second source's differing app name is kept as `app_name`.
- Beta tracks come only from SideStore-style `releaseChannels`.
- Not checked: which version the app page/install uses by default (page JS), `baristore/web.py`.

## How other stores handle it (for the PR's argument)

- **Feather / Ksign**: `VersionHistoryView.swift` lists every entry of `versions[]` in file order; each can be downloaded from a context menu. Default install is `versions.first`.
- **AltStore Classic**: uses `versions.first` as latest; `DownloadAppOperation.swift` offers "the last version compatible with this device" when the newest is too new for the device's iOS. No general history picker.
- **SideStore**: only the latest supported version; no history screen.
- AltSource spec (https://faq.altstore.io/developers/make-a-source): `versions[]` is newest-first; one app per bundle ID per source.

## Idea for the PR

- Keep all of `versions[]` per source in `parse_source()` instead of `versions[:1]`.
- Show a version list on the app page, newest first, each installable; default stays the first.
- Optionally, like AltStore, fall back to the newest version whose `minOSVersion`/`maxOSVersion` fits the device.

## Why it matters more now

This repo's Source Files publish builds of one tweak made for older iOS ("YTKACE … iOS 15+") as older versions inside one app (one **Variant**). BariStore shows only the newest, which may need a newer iOS than the device has, so those older builds are unreachable there.

## Related, not in scope

Different tweaks sharing one bundle ID (e.g. "InstaRocketCracked" and "InstagramNyx" on `com.burbn.instagram`) used to collapse into one app in every store, because the AltSource spec allows one app per bundle ID per source. This repo now avoids that by giving each **Variant** its own derived bundle ID (ADR-0002), so it needs no BariStore change.

## Comments

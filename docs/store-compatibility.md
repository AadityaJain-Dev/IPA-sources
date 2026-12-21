# How Stores read a source

These notes come from reading each **Store**'s source code on 2026-12-21/22. Nothing was tested on a device. Paths are relative to each project's repository. Re-check them before relying on details: these apps change often.

## Summary

| | Same bundle ID twice in one source | `versions[]` | Source `identifier` | JSON bundle ID used for | Rewritten (derived) bundle ID |
|---|---|---|---|---|---|
| **AltStore Classic** | **Rejects the whole source** | Only the first is "latest"; must be newest-first | Ignored (the URL is the identity) | Install-time check against the IPA | ❌ Install fails, no override |
| **SideStore** | Keeps the first, silently drops the rest | First only; no history screen | Ignored (the URL is the identity) | Install-time check (can be turned off) | ⚠️ Works once "Bundle Identifier Check" is turned off |
| **Feather** | Every **Entry** is its own row | First is the default; **version history** lists all | **Must be unique** | Update link only | ✅ Works; updates tracked per **Variant** |
| **Ksign** | Every **Entry** is its own row | First is the default; version history | **Must be unique** | Nothing important | ✅ Works |
| **BariStore** | Keeps the first, drops the rest | `versions[:1]` only | **Must be unique** (duplicates fold together) | Catalog key and update link | ✅ Works; updates tracked per **Variant** |

Common to all of them:

- Put the newest version first. None of them sort.
- One invalid app makes AltStore, SideStore and Feather reject the **whole** source.
- Unknown fields are ignored, so ESign fields (`icon`, `bundleID`, `fullDate`, `type`) are harmless.

## AltStore Classic (`altstoreio/AltStore`, branch `classic`)

- `AltStore/Operations/FetchSourceOperation.swift`, `verify()`:
  - A repeated bundle ID throws `SourceError.duplicateBundleID`, and the whole source fails.
  - A repeated `version|buildVersion` inside one app throws `duplicateVersion`.
- `AltStoreCore/Model/StoreApp.swift`, `setVersions()`:
  - `latestSupportedVersion = versions.first(where: { $0.isSupported })`. There is no sorting.
  - The docs say to add new versions "to the beginning" and that AltStore "does not use dates".
- `versions[]` matters at install time in one place: `DownloadAppOperation.swift` offers "the last version compatible with this device" when the newest is too new.
- Legacy top-level `version`, `downloadURL` and similar are decoded only when `versions` is absent.
- Required fields:
  - source: `name`
  - app: `name`, `bundleIdentifier`, `developerName`, `iconURL`, `localizedDescription`
  - version: `version`, `date` (ISO 8601 or `YYYY-MM-DD`), `downloadURL`, `size` (Int64)
- Also fatal: an invalid `tintColor`, iPad screenshots without a size, a privacy permission without a usage description, or any `marketplaceID`.
- The JSON `identifier` is not read. The source ID is the normalized URL (`Source.sourceID(from:)`).
- `VerifyAppOperation.swift`: `guard app.bundleIdentifier == self.context.bundleIdentifier else { throw VerificationError.mismatchedBundleIdentifiers }`, with the message: "The bundle ID … does not match the one specified by the source". There is no setting to skip it; the only exception is hardcoded for Dolphin.
- The same operation then checks the version (`verifyDownloadedVersion`): the IPA's version must equal the source's `version` (`VerificationError.mismatchedVersion`), and, when the source gives a `buildVersion`, the IPA's build version must equal it (`mismatchedBuildVersion`). This is why published `version` and `buildVersion` come from the IPA's Info.plist when it has been read.
- It also checks the IPA's version against the source's and the app's entitlements against `appPermissions`. Those failures stop the install, not the source.
- Re-signing always changes the ID to `<IPA id>.<teamID>`.
- Update link: `installedApp.storeApp` is set at install. Updates compare versions only.
- `minOSVersion`/`maxOSVersion` are per version. Unsupported versions are skipped when picking the latest.

## SideStore (`SideStore/SideStore`, branch `develop`)

- `SideStore/Core/Operations/StandaloneOperations/FetchSourceOperation.swift`: a duplicate bundle ID is **deleted with a debug warning** (the first wins), not rejected. Duplicate versions are deleted the same way.
- `AltStore/Core/Model/StoreApp.swift`: `latestAvailableVersion = versions.first`. There is no version-history screen.
- `releaseChannels` is a SideStore-only feature: tracks such as `stable`, `nightly` and `alpha`. A `stable` track replaces `versions`.
- Required fields are the same as AltStore's.
  - `size` is Int32 when only the legacy fields are present.
  - Dates must be ISO 8601 with a timezone, or a plain date. Fractional seconds probably fail.
  - JSON5 is accepted.
- Source identity is the normalized URL; the JSON `identifier` is stored as `groupID`.
- Bundle ID check: `PipelineOperations/VerifyAppOperation.swift` runs only if `isBundleIDVerificationEnabled`.
  - It is on by default.
  - It can be turned off at *Settings → Advanced → User Customizations → "Bundle Identifier Check"*, or with "Disable All Verifications".
- Re-signing uses `targetBundleIdentifier` (the source's or a custom ID) plus the team ID. With the check off, derived IDs therefore install side by side.
- Open bug: an older version from another source can be offered as an update when one source fails to refresh (SideStore issue #1649).

## Feather (`claration/feather`, formerly `khcrysalis/Feather`)

- Model: `AltSourceKit/Sources/AltSourceKit/Models/ASRepository.swift`. It is decoded with a plain `JSONDecoder`, so **one bad app fails the source**.
  - `iconURL` is required and must be a valid URL.
  - These fields are strictly typed: `name`, `developerName`, `localizedDescription`, `subtitle`, `version`, `downloadURL`, `minOSVersion` (must be a string) and `tintColor`.
  - `size` and `date` are lenient.
  - `apps` must be non-empty.
  - A `marketplaceID` is rejected.
- Source browser: every `apps[]` entry is its own row (`SourceAppsTableRepresentableView.swift`), with no dedup.
- `VersionHistoryView.swift` lists every `versions[]` entry in file order, each downloadable. The default install is `versions.first`.
- Update check (`Feather/Backend/Observable/UpdateManager.swift`):
  - It matches with `repository.apps.first(where: { $0.id == sourceAppIdentifier })` and reports an update when `remoteVersion != sourceAppVersion`.
  - `sourceAppIdentifier` is the **JSON** bundle ID, stored at import (`Storage+SourceMetadata.swift`).
- Signing uses the IPA's own ID, or a custom ID the user chooses (`SigningHandler.swift`). The JSON ID appears only in the detail view and the download key.
- Source identity is `data.id ?? url`. A repeated `identifier` gives "Repository already added".
- Quirk: an app whose ID ends with `Beta` gets " (BETA)" added to its name.

## Ksign (`Nyasami/Ksign`)

- Near-copy of Feather's model, but a missing `iconURL` is tolerated.
- No update manager, and imports don't record their source.
- Signs with the IPA's ID. Has the same "Beta" suffix quirk.

## BariStore (`barismd/BariStore`)

- Python plus a web UI. It reads **AltSource only**: a top-level `apps` list is required, and `bundleIdentifier` per app.
- `baristore/store.py`, `parse_source()`: takes `versions[:1]` and does no dedup.
- `_build()` merges apps by key (the JSON bundle ID). A second app with the same key from the same source is dropped; the first in file order wins.
- The same bundle ID from different sources becomes one card with one version per source.
- The source name is the top-level `name`. A non-empty `identifier` dedups sources: a later source with the same identifier is folded into the first.
- Signing uses the IPA's ID (`install.py`, `new_identifier(main.id, team)`). A second install of the same ID gets `…2.TEAM`.
- Install records store `original_id` and `store_key` (the JSON ID). Updates and "installed" badges match on `store_key`.
- Bulk import (`page/sources.js`):
  - up to 500 sources at a time, `https` only
  - pasted text with one URL per line (`#` comments allowed), or a `.txt`/`.json` file
- Avoid `.Beta` in IDs: `kind_for` checks `".Beta" in original_id`.

## ESign / Scarlet (closed source)

- No public schema was found. ESign is believed to use `bundleID`, `fullDate` and `type` (possibly app/game); Scarlet is believed to use a `META` block. Their meaning is unconfirmed.
- We keep these fields exactly as the **Aggregate Repo** provides them.

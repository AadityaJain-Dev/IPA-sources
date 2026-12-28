# How Stores read a source

These notes come from reading each **Store**'s source code on 2026-12-21/22 and again on 2026-12-27, when `category`, `appPermissions`, screenshots, dates and colours were added. Nothing was tested on a device. Paths are relative to each project's repository. Re-check them before relying on details: these apps change often.

Read on 2026-12-27, at these commits:

| Store | Repository, branch | Commit |
|---|---|---|
| AltStore Classic | `altstoreio/AltStore`, `classic` | `96adc5d` (2026-11-25) |
| AltStore PAL | `altstoreio/AltStore`, `marketplace` | `56854e6` (2026-07-14) |
| SideStore | `SideStore/SideStore`, `develop` | `0a83c78` (2026-12-25) |
| Feather | `claration/feather`, `main` | `dcd33d8` (2026-12-12) |
| Ksign | `Nyasami/Ksign`, `main` | `c14dedc` (2026-10-23) |
| BariStore | `barismd/BariStore`, `main` | `435d196` (2026-12-26) |
| FlareStore, ESign, Scarlet | closed source | their own websites only |

## Summary

| | Same bundle ID twice in one source | `versions[]` | Source `identifier` | JSON bundle ID used for | Rewritten (derived) bundle ID |
|---|---|---|---|---|---|
| **AltStore Classic** | **Rejects the whole source** | Only the first is "latest"; must be newest-first | Ignored (the URL is the identity) | Install-time check against the IPA | ❌ Install fails, no override |
| **SideStore** | Keeps the first, silently drops the rest | First only; no history screen | Ignored (the URL is the identity) | Install-time check (can be turned off) | ⚠️ Works once "Bundle Identifier Check" is turned off |
| **Feather** | Every **Entry** is its own row | First is the default; **version history** lists all | **Must be unique** | Update link only | ✅ Works; updates tracked per **Variant** |
| **Ksign** | Every **Entry** is its own row | First is the default; version history | **Must be unique** | Nothing important | ✅ Works |
| **BariStore** | Keeps the first, drops the rest | `versions[:1]` only | **Must be unique** (duplicates fold together) | Catalog key and update link | ✅ Works; updates tracked per **Variant** |
| **FlareStore** | Unknown (closed source) | Unknown whether older versions are shown; its own editor writes only the legacy flat fields | Unknown | Unknown | Unknown; our current files work (maintainer's report) |

Common to all of them:

- Put the newest version first. None of them sort.
- One invalid app makes AltStore, SideStore and Feather reject the **whole** source.
- Unknown fields are ignored, so ESign fields (`icon`, `bundleID`, `fullDate`, `type`) and Scarlet's `META` are harmless.

### The same bundle ID in several sources

One **Variant** per **App** keeps the real bundle ID in each **Source File** (ADR-0002), so a **Shared Bundle ID** is common: on 2026-12-28, 373 bundle IDs were published by more than one **Source File**, covering 909 apps. `com.burbn.instagram` was in 15, each a different tweak. Read from each project's code on 2026-12-28 and not run on a device:

| Store | Shown as | Whose name, description and icon | Updates come from |
|---|---|---|---|
| **AltStore** (`marketplace`, `56854e66`) | Two apps: `StoreApp` is unique on source + bundle ID | Each its own | The source it was installed from (`InstalledApp.storeApp`). Installing the other one replaces the first, and updates then follow the new source |
| **SideStore** (`develop`, `a6cb0e7b`) | Two apps, as AltStore | Each its own | The source it was installed from. Installing the other one replaces the first unless the user changes the app ID |
| **Feather** (`main`, `dcd33d84`) | Two apps: "All Repositories" is a flat list of every source's apps | Each its own | The source it was downloaded from (`sourceRepositoryURL` + `sourceAppIdentifier`) |
| **Ksign** (`main`, `c14dedc0`) | Two apps, as Feather | Each its own | No source-linked update check found |
| **BariStore** (1.7.2, `f5ee573`) | **One app**, with one version per source | **The first source's** for name, developer, subtitle, description and tint; the first that has one for icon, screenshots and category | The source and channel it was installed from (`app.offer()`) |
| **FlareStore** | Unknown (closed source) | Unknown | Unknown |

So only BariStore mixes them up. Its page opens on the newest version from any source but shows the first source's description, icon and screenshots. The fix is in BariStore, not in our IDs, as an issue filed there.

### `category` and `appPermissions` across Stores

| | `category`: type | Values it knows | Missing or unknown value | Shown to the user | `appPermissions` |
|---|---|---|---|---|---|
| **AltStore Classic** | String, or the whole source fails | `developer`, `entertainment`, `games`, `lifestyle`, `photo-video`, `social`, `utilities`, `other` (matched after lowercasing) | Treated as **Other**; never fatal | Yes: a Categories shelf in Browse and a category filter | Read. A privacy key without a usage description fails the **whole source**. At install, every entitlement and `*UsageDescription` key in the IPA must be listed, or an "undeclared permissions" alert appears |
| **SideStore** | String, or the whole source fails | Same list as AltStore | Treated as **Other**; never fatal | Yes, as in AltStore | Read, with the same fatal rule. The install-time check is **off by default** and runs only for sources with `"version": 2` or more |
| **Feather** | String, or the whole source fails | Any string | Missing: no row. Any string is shown | As a "Category" row on the app page, `capitalized` (`photo-video` → "Photo-Video") | Read leniently: a bad `entitlements` or `privacy` is ignored, but `appPermissions` that is not an object fails the source. Shown on the app page |
| **Ksign** | As Feather | Any string | As Feather (an empty string shows no row) | As Feather | As Feather |
| **BariStore** | Any; a non-string reads as empty | AltStore's list plus its own `stores` | Shown under **Other**; never fatal | Yes: one shelf per category on Featured, and a page per category | Not read |
| **FlareStore** | Unknown | Unknown | Unknown | Unknown | Unknown |

Decisions taken from this (2026-12-27; recorded in [docs/design.md](design.md) *Source File format* and *Non-goals*):

- **`category` is always one of AltStore's eight lowercase values, or absent.** Never a free-form genre: AltStore, SideStore and BariStore would file the app under Other, and Feather and Ksign would show the raw text. Every Store above accepts the eight values, and AltStore, SideStore and BariStore put the app on the matching shelf. The plan is in [.scratch/source-categories](../.scratch/source-categories/spec.md).
- **`appPermissions` is never written.** Without entitlements, AltStore's undeclared-permissions alert stays anyway. Reading them needs the whole compressed main program, which was judged not worth downloading. An empty usage description would make AltStore and SideStore reject the whole Source File. The IPA's permission keys are still collected as internal data for the website. If this is ever reopened, the one form AltStore, SideStore and Feather read the same way is `{ "entitlements": ["…"], "privacy": { "NS…UsageDescription": "…" } }`, with a non-empty description for every privacy key (details under each Store).

## Dates, colours and screenshots

These rules come from the decoders below. `src/source-file.js` follows them (spec "Source File format").

- **Dates**: AltStore and SideStore parse `date` with `ISO8601DateFormatter`, first with `[.withFullDate, .withFullTime, .withTimeZone]`, then with `[.withFullDate]` (`FetchSourceOperation.swift`). Fractional seconds (`2026-12-21T10:20:30.000Z`) match neither, and the whole source fails with "Date is in invalid format". We write `YYYY-MM-DD` or whole seconds in UTC. Feather, Ksign and BariStore accept both.
- **`tintColor`**: AltStore's `UIColor(hexString:)` (`AltStoreCore/Extensions/UIColor+Hex.swift`) accepts 3, 6 or 8 hex digits and reads 8 as **ARGB**. Anything else fails the whole source. Feather's `String.toRGBA()` (`AltSourceKit/…/Color+Codable.swift`) reads 8 digits as **RGBA** and draws any length other than 6 or 8 as black, without failing. Six digits mean the same colour in both, so that is all we write.
- **A source's own `description` and `tintColor`** (top level): AltStore and SideStore read `description` as an optional string and show the source page in its `tintColor`, or the first app's when there is none; a `tintColor` that is not a hex colour fails the whole source (`Source.swift`, read 2026-12-28). Feather and Ksign decode both as optional (`ASRepository.swift`). BariStore reads neither: `parse_source()` takes only the name, the apps and the news.
- **Screenshots**: AltStore and SideStore read `screenshots` as an array or as `{ iphone, ipad }`. Each item is a URL string or `{ imageURL, width, height }`, with sizes read as **Int16** (`AltStoreCore/Model/AppScreenshot.swift`, `AppScreenshots`). An iPad screenshot without a size fails the whole source (`FetchSourceOperation.verify()`, `missingScreenshotSize`). `screenshotURLs` is read only when `screenshots` is absent, and it must be an array of URLs. Feather and Ksign never read `screenshots` (its decoder is an unimplemented stub). They show only `screenshotURLs`, decoded strictly as `[URL]`, so one bad item fails the source. BariStore reads every form. We write both fields, already cleaned.

## AltStore Classic (`altstoreio/AltStore`, branch `classic`)

- `AltStore/Operations/FetchSourceOperation.swift`, `verify()`:
  - A repeated bundle ID throws `SourceError.duplicateBundleID`, and the whole source fails.
  - A repeated `version|buildVersion` inside one app throws `duplicateVersion`.
  - A privacy permission without a usage description throws `missingPermissionUsageDescription`.
  - An iPad screenshot without a size throws `missingScreenshotSize`.
  - Any `marketplaceID` throws `marketplaceNotSupported`.
- `AltStoreCore/Model/StoreApp.swift`, `setVersions()`:
  - `latestSupportedVersion = versions.first(where: { $0.isSupported })`. There is no sorting.
  - The docs say to add new versions "to the beginning" and that AltStore "does not use dates".
- `versions[]` matters at install time in one place: `DownloadAppOperation.swift` offers "the last version compatible with this device" when the newest is too new.
- Legacy top-level `version`, `downloadURL` and similar are decoded only when `versions` is absent.
- Required fields (`StoreApp.init(from:)`, `AppVersion.init(from:)`, `Source.init(from:)`):
  - source: `name`
  - app: `name`, `bundleIdentifier`, `developerName`, `iconURL`, `localizedDescription`
  - version: `version`, `date` (see *Dates* above), `downloadURL`, `size` (Int64)
- Typed optional fields fail the whole source when their type is wrong, for example a non-string `subtitle`, a non-Bool `beta`, a non-string `minOSVersion`, or a `website` that is not a URL. JSON5 is accepted (`decoder.allowsJSON5`).
- The JSON `identifier` is not read. The source ID is the normalized URL (`Source.sourceID(from:)`), and `verify()` fails a refresh whose ID changed (`changedID`).
- `VerifyAppOperation.swift`: `guard app.bundleIdentifier == self.context.bundleIdentifier else { throw VerificationError.mismatchedBundleIdentifiers }`, with the message "The bundle ID … does not match the one specified by the source". There is no setting to skip it; the only exception is hardcoded for Dolphin.
- The same operation then checks the version (`verifyDownloadedVersion`): the IPA's version must equal the source's `version` (`VerificationError.mismatchedVersion`). When the source gives a `buildVersion`, the IPA's build version must equal it too (`mismatchedBuildVersion`). This is why published `version` and `buildVersion` come from the IPA's Info.plist when it has been read.
- Re-signing always changes the ID to `<IPA id>.<teamID>`.
- Update link: `installedApp.storeApp` is set at install. Updates compare versions only.
- `minOSVersion`/`maxOSVersion` are per version. Unsupported versions are skipped when picking the latest.

### `category` in AltStore

- `StoreApp.init(from:)`: `if let rawCategory = try container.decodeIfPresent(String.self, forKey: .category) { self._category = rawCategory.lowercased() }`. A non-string `category` therefore fails the whole source. A string is stored lowercased, whatever it says.
- `AltStoreCore/Types/StoreCategory.swift`: `enum StoreCategory: String` has `developer`, `entertainment`, `games`, `lifestyle`, `photoAndVideo = "photo-video"`, `social`, `utilities` and `other`. The names shown are "Developer", "Entertainment", "Games", "Lifestyle", "Photo & Video", "Social", "Utilities" and "Other".
- `StoreApp.category` is `StoreCategory(rawValue: _category)`, so an unknown value is `nil`. `StoreApp.otherCategoryPredicate` puts `nil` and every unknown value under **Other** (`_category == nil OR NOT (_category IN known)`). `Photo & Video` (lowercased to `photo & video`) is therefore Other; only `photo-video` works.
- Shown to the user: `Browse/FeaturedViewController.swift` draws one Categories tile per category that has an app, with Other always last. `Browse/BrowseViewController.swift` filters by category and offers a menu of the categories present (`makeCategoryActions()`).

### `appPermissions` in AltStore

- Decoded by `AppPermissions` in `AltStoreCore/Model/AppPermission.swift`; `appPermissions` must be an object.
- `entitlements` may be:
  - an array of strings (the default form)
  - an object whose keys are the entitlements; values are ignored
  - legacy: an array of `{ "name": "…" }`, where a missing `name` fails the source
- `privacy` may be:
  - an object of `"NS…UsageDescription": "description"` (the default form)
  - legacy: an array of `{ "name": "Camera", "usageDescription": "…" }`. The name is turned into `NS` + name + `UsageDescription`, so `name` here is the short name, unlike in Feather
- `verify()`: every privacy permission needs a usage description, or the whole source fails. `usageDescription` returns `nil` for an empty string (`_usageDescription.isEmpty ? nil : …`), so `""` is as fatal as `null`.
- Install-time check (`VerifyAppOperation.verifyPermissions`) runs unless `permissionCheckingDisabled`, which is `false` in release builds (`UserDefaults+AltStore.swift`):
  - It collects the IPA's entitlements, from the app and its extensions. It leaves out `application-identifier` and `com.apple.developer.team-identifier`, and drops `get-task-allow` when it is false.
  - On iOS 16 and later, it adds every Info.plist key of the app and its extensions that matches `(NS)?<name>UsageDescription<suffix>` (`Regex+Permissions.swift`).
  - Every one must appear in the source's `appPermissions`. A legacy short privacy name also counts.
  - Missing ones throw `undeclaredPermissions`. With a screen to show it on, the user sees an alert with **Install Anyway**. Without one, for example during a background update, the install fails.
  - Sources on AltStore's recommended list are exempt.
  - A first install uses mode `.all` and an update uses `.added` (`AppManager.swift`), which asks the user to review newly added entitlements.
- So today, with no `appPermissions` in our files, AltStore shows the undeclared-permissions alert for any IPA with an entitlement or a usage-description key. Listing only privacy keys (what the planned re-read collects) would not remove the alert while entitlements stay unlisted. Entitlements live in the code signature inside the main binary, which partial downloads do not read today.

### AltStore PAL (branch `marketplace`)

- The same decoder, built with `MARKETPLACE`. `verify()` then **requires** a `marketplaceID` on every app (`marketplaceRequired`), and every version needs a `buildVersion`. Our Source Files cannot be added to AltStore PAL, and that is not a goal.

## SideStore (`SideStore/SideStore`, branch `develop`)

- `SideStore/Core/Operations/StandaloneOperations/FetchSourceOperation.swift`: a duplicate bundle ID is **deleted with a debug warning** (the first wins), not rejected. Duplicate versions are deleted the same way.
- `AltStore/Core/Model/StoreApp.swift`: `latestAvailableVersion = versions.first`. There is no version-history screen.
- `releaseChannels` is a SideStore-only feature: tracks such as `stable`, `nightly` and `alpha`. A `stable` track replaces `versions`.
- Required fields are the same as AltStore's.
  - `size` is Int32 when only the legacy fields are present.
  - Dates are parsed as in AltStore: fractional seconds fail the whole source.
  - JSON5 is accepted.
  - A source-level `version`, when present, must be an integer (`Source.swift`); it defaults to 1.
- `verify()` keeps AltStore's other fatal rules: a privacy permission without a usage description, an iPad screenshot without a size, and any `marketplaceID`.
- Source identity is the normalized URL; the JSON `identifier` is stored as `groupID`.
- Bundle ID check: `PipelineOperations/VerifyAppOperation.swift` runs only if `isBundleIDVerificationEnabled`.
  - It is on by default.
  - It can be turned off at *Settings → Advanced → User Customizations → "Bundle Identifier Check"*, or with "Disable All Verifications".
- Re-signing uses `targetBundleIdentifier` (the source's or a custom ID) plus the team ID. With the check off, derived IDs therefore install side by side.
- Open bug: an older version from another source can be offered as an update when one source fails to refresh (SideStore issue #1649).

### `category` and `appPermissions` in SideStore

- `category`: the same code as AltStore (`StoreApp.swift`, `AltStore/Core/Types/StoreCategory.swift` with the same eight values, `otherCategoryPredicate`, and `Browse/FeaturedViewController.swift`). A string is required; unknown values are Other.
- `appPermissions`: the same decoder as AltStore (`AltStore/Core/Model/AppPermission.swift`). Screenshot items that fail as URLs fall back to objects on any error, not only a type mismatch (`AppScreenshot.swift`).
- Install-time permission check (`VerifyAppOperation.swift`, step 6): it runs only when `permissionCheckingDisabled` is false **and** the source's `version` is 2 or more (`isSourceAtLeastV2`). `permissionCheckingDisabled` defaults to `true` (`UserDefaults+AltStore.swift`). Undeclared permissions are an error, with no Install Anyway. Our files have no `version`, so the check never runs for them.

## Feather (`claration/feather`, formerly `khcrysalis/Feather`)

- Model: `AltSourceKit/Sources/AltSourceKit/Models/ASRepository.swift`. It is decoded with a plain `JSONDecoder`, so **one bad app fails the source**.
  - `iconURL` is required and must be a valid URL.
  - These fields are strictly typed: `name`, `developerName`, `localizedDescription`, `subtitle`, `category`, `version`, `downloadURL`, `minOSVersion` (must be a string), `screenshotURLs` (`[URL]`) and `appPermissions` (must be an object).
  - `size`, `date` and `beta` are lenient. `tintColor` accepts any string (see *Dates, colours and screenshots*).
  - `apps` must be non-empty.
  - A `marketplaceID` is rejected.
  - Each `news` item needs string `identifier`, `title` and `caption`; we write `news: []`.
- Source browser: every `apps[]` entry is its own row (`SourceAppsTableRepresentableView.swift`), with no dedup.
- `VersionHistoryView.swift` lists every `versions[]` entry in file order, each downloadable. The default install is `versions.first`.
- Update check (`Feather/Backend/Observable/UpdateManager.swift`):
  - It matches with `repository.apps.first(where: { $0.id == sourceAppIdentifier })` and reports an update when `remoteVersion != sourceAppVersion`.
  - `sourceAppIdentifier` is the **JSON** bundle ID, stored at import (`Storage+SourceMetadata.swift`).
- Signing uses the IPA's own ID, or a custom ID the user chooses (`SigningHandler.swift`). The JSON ID appears only in the detail view and the download key.
- Source identity is `data.id ?? url`. A repeated `identifier` gives "Repository already added".
- Quirk: an app whose ID ends with `Beta` gets " (BETA)" added to its name.

### `category` and `appPermissions` in Feather

- `category`: `try container.decodeIfPresent(String.self, forKey: .category)`, so it must be a string. There is no list. `Feather/Views/Sources/Apps/Detail/SourceAppsDetailView.swift` shows it as a "Category" row with `category.capitalized`. Feather does not group or filter by it.
- `appPermissions` (`ASRepository.AppPermissions`):
  - `entitlements` is read as an array of strings, inside `try?`, so any other form is silently ignored.
  - `privacy` is first read as an array of `{ name, usageDescription }`, again inside `try?`. When that fails, it is read as an object of `"key": "description"` (`PrivacyDictionary`). Anything else is ignored.
  - Nothing is checked at install.
  - The app page shows a Permissions section: the entitlements, then each privacy key with its description.
  - Here `name` in the array form is used as given, while AltStore turns it into `NS<name>UsageDescription`. Only the object form means the same in both.
- The legacy app-level `permissions` field is an array of `{ type, usageDescription }`, both required strings; a malformed one fails the source. We never write it.

## Ksign (`Nyasami/Ksign`)

- Near-copy of Feather's model (`AltSourceKit/Sources/AltSourceKit/Models/ASRepository.swift`). A missing or invalid `iconURL` is tolerated (`try?`), and there is no app-level `date` key.
- `category`, `appPermissions` and screenshots are decoded exactly as in Feather. `Ksign/Views/Sources/Apps/Detail/SourceAppsDetailView.swift` shows the category, `capitalized`, only when it is non-empty, and shows the same Permissions section.
- No update manager, and imports don't record their source.
- Signs with the IPA's ID. Has the same "Beta" suffix quirk.

## BariStore (`barismd/BariStore`)

- Python plus a web UI. It reads **AltSource only**: a top-level `apps` list is required, and `bundleIdentifier` per app.
- `baristore/store.py`, `parse_source()`: takes `versions[:1]` and does no dedup. Since 2026-12 it also reads SideStore's `releaseChannels`: a `stable` track stands in for missing `versions`, and other tracks are offered beside it.
- Every field is read through `_text()`, `_list()` and `_size()`, which turn a wrong type into an empty value. A bad field never drops a source or an app; an app without `bundleIdentifier` or a download URL is skipped.
- `_build()` merges apps by key (the JSON bundle ID). A second app with the same key from the same source is dropped; the first in file order wins.
- The same bundle ID from different sources becomes one card with one version per source. Its name, developer, subtitle, description and tint come from the first source in the user's list. Its icon, screenshots and category come from the first source that has them. The page opens on the newest stable version from any source (`page/store.js`, `defaultVersion()`). It shows that version's own name (`app_name`) and notes, but the card's description, icon and screenshots(1.7.2).
- The Sources tab draws a generic glyph for every source but BariStore's own, and no source's `iconURL` is read (`page/sources.js`, `srcIcon()`).
- The source name is the top-level `name`. A non-empty `identifier` dedups sources: a later source with the same identifier is folded into the first.
- Signing uses the IPA's ID (`install.py`, `new_identifier(main.id, team)`). A second install of the same ID gets `…2.TEAM`.
- Install records store `original_id` and `store_key` (the JSON ID). Updates and "installed" badges match on `store_key`.
- Bulk import (`page/sources.js`):
  - up to 500 sources at a time, `https` only
  - pasted text with one URL per line (`#` comments allowed), or a `.txt`/`.json` file
- Avoid `.Beta` in IDs: `kind_for` checks `".Beta" in original_id`.

### `category`, screenshots and `appPermissions` in BariStore

- `parse_source()` stores `_text(a, "category").lower()`.
- `baristore/page/store.js`: `CATEGORIES` lists AltStore's identifiers plus BariStore's own `stores`: `games`, `entertainment`, `stores`, `utilities`, `developer`, `photo-video`, `social`, `lifestyle`, `other`. `categoryOf()` maps any other value, or none, to `other`.
- Featured shows one shelf per category, and each has a "See all" page (`VIEWS.category`).
- `screenshots()` in `store.py` reads URLs, `{ imageURL, width, height }` objects, `{ iphone, ipad }`, or the legacy `screenshotURLs`.
- `appPermissions` is not read.

## FlareStore (`flarestore.app`, closed source)

- The Store the maintainer called "FlareStore" is real: **FlareStore** (also written "Flare Store"), at `https://flarestore.app`. It is a closed-source signer and installer, sold together with signing certificates (`flarestore.vip`). No source code or schema is published, so how it decodes a source is unknown.
- Its site says the app reads repositories in the AltStore, SideStore or ESign formats (`flarestore.app/about/`, "Repository Tools"; `flarestore.app/repo-decoder/`).
- Its own Repository Creator (`flarestore.app/repo-creator/`, `buildSource()` in the page's script) writes only:
  - source: `name`, `identifier`, `subtitle`, `description`, `iconURL`, `headerURL`, `website`, `tintColor`, `news`
  - app: `name`, `bundleIdentifier`, `developerName`, `subtitle`, `localizedDescription`, `iconURL`, `tintColor`, the legacy flat `version`, `versionDate`, `versionDescription`, `downloadURL`, `size` (integer), and `screenshotURLs`
  - never `versions`, `category`, `appPermissions` or `screenshots`

  A Store whose own editor writes this shape must read it, so we keep writing the legacy flat fields and `screenshotURLs`.
- Reported by the maintainer on 2026-12-27, from talking to a FlareStore user (not from code, and not tested on a device here):
  - FlareStore can import many sources at once, like BariStore's bulk import.
  - Our current Source Files load and work in FlareStore.
- Unknown, and not testable here: whether FlareStore shows older versions from `versions[]`, beyond the newest build that the legacy flat fields also describe.
- Reports from other projects' source maintainers (not confirmed by the vendor):
  - FlareStore treats any `github.com` address as a GitHub repository, reads its releases, and ignores a JSON file there (`Githyot/Reel-House` pull request 53). Our files are served from our own domain.
  - One large community source with mixed `screenshots` forms is linked to FlareStore closing on its repositories screen. The cause is unconfirmed (`masspimentel/flare-repo`, `diagnostics/README.md`).
- Whether FlareStore reads or shows `category` or `appPermissions` is unknown. Only fields every open Store accepts should be written; AltStore's eight lowercase category values are plain strings, which any decoder that reads `category` at all must accept.

## ESign / Scarlet / GBox (closed source)

- No public schema was found. ESign is believed to use `bundleID`, `fullDate` and `type` (possibly app/game); Scarlet is believed to use a `META` block. Their meaning is unconfirmed. FlareStore's Repository Decoder says ESign and Scarlet export sources in their own encoded formats, but both read a plain AltStore-format URL.
- We keep these fields exactly as the **Aggregate Repo** provides them, and aim only to stay harmless in these Stores.

# IPA re-read: richer facts, read once, and a clearer Facts Summary

Status: needs-triage

Agreed in a discussion with the maintainer on 2026-12-27. Part of the [roadmap](../roadmap.md). Vocabulary: [GLOSSARY.md](../../GLOSSARY.md). Today's reader: [docs/design.md](../../docs/design.md) *IPA inspection*.

## Goal

1. Collect, in **one** full re-read of every IPA, all the facts we have agreed are worth having. That covers today's **Facts Summary** and the planned website features (app search, tweak stats, developer pages). Everything gets read once, instead of re-reading ~17k IPAs for each new idea.
2. Make the **Facts Summary** shorter and more useful to the person installing the app.

## What is true today

- Each read fetches the zip's file list and `Info.plist`, then keeps 8 facts: size, extension names, library names, bundle ID, minimum iOS, devices, version and build version. Everything else in the file list and `Info.plist` is thrown away.
- `npm run seed` skips every IPA that already has an `ok` record, so running it again collects nothing new.
- The facts store (`_state/ipa-facts.jsonl`) on 2026-12-27: 16,913 IPAs, 16,882 `ok`.
- Measured from it:
  - 5,874 builds (35%) have 3 or more extensions, and 643 have 9 or more.
  - Of 15,139 builds with a non-ignored library there are 1,870 distinct library names; the top 30 cover 74% of those builds, and 853 names appear in one build only.
  - `blatantspatch` is in 8,262 builds (8,153 from AppTesters), and it is the only library in just 2 of them.
  - Only 17 of 3,387 real bundle IDs extend another app's ID, and most are genuine beta channels.

## Decisions (with reasons)

### New facts kept

**From what each read already downloads (no extra request):**

- `frameworks`: the names of `Payload/*.app/Frameworks/*.framework`. Tweaks shipped as frameworks are invisible today.
- `bundles`: the names of `*.bundle` folders in the app folder (tweak settings bundles such as `YTLitePrefs.bundle`).
- `tweakFiles`: path, CRC32 and uncompressed size of every `.dylib` anywhere in the app (excluding `libswift*`) and of every `.plist` inside a `*.bundle`. The zip's file list carries CRC32 per file, so this identifies a tweak build without downloading it. Uses:
  - "Tweak updated"
  - counting one tweak build once in stats
  - downloading each distinct tweak file once
- `hasITunesMetadata`: whether `iTunesMetadata.plist` is at the zip's root.
- **Dates**, three independent ones, since no single one can be trusted:
  - `packedAt`: the newest file time in the zip's file list. It is local time with no time zone, at 2-second resolution, and some tools write a fixed or zero date.
  - `lastModified`: the HTTP `Last-Modified` header from the `HEAD` request each read already sends (an upload time on GitHub; some proxies give the fetch time).
  - The **Entry**'s own `versionDate`, as today.
- **From `Info.plist`:**
  - `displayName` (`CFBundleDisplayName`, else `CFBundleName`)
  - `executable` (`CFBundleExecutable`)
  - `iconFiles` (from `CFBundleIcons`)
  - `requiredCapabilities` (`UIRequiredDeviceCapabilities`)
  - `permissions`: the `NS*UsageDescription` **key names only**

**Small extra reads per IPA:**

- **Start of the main program** (`main`). Read the program's local header plus enough compressed bytes to inflate the Mach-O header and load commands (raw deflate with `Z_SYNC_FLUSH`, which takes a truncated stream). Keep:
  - `loads`: the libraries it loads, leaving out `/System/`, `/usr/lib/` and `libswift*`. This tells the main tweak (loaded by the app) from its helpers (loaded by the tweak), which the tweak stats page needs.
  - `encrypted`: from `cryptid`. **Stored, not shown.**
  - `minOS`: from `LC_BUILD_VERSION` / `LC_VERSION_MIN_IPHONEOS`. **Stored, not shown.**

  A fat binary whose arm64 slice starts beyond the read cap gets `main: { unread: "<reason>" }`.
- **`iTunesMetadata.plist`, when present.** Take only these keys:
  - `itemId`: the number in App Store links such as `apps.apple.com/…/id878783582`
  - `softwareVersionBundleId`: the official bundle ID
  - `itemName`
  - `artistName` and `artistId`: the developer
  - `genre`, `genreId` and `subgenres` (`{ genreId, genre }`, as [source-categories](../source-categories/spec.md) reads them)
  - `releaseDate`

  **Never** read or store anything else from this file. It holds the downloader's Apple ID email, name and purchase details. The raw file is never stored or logged. One build per **App** with the file is enough to know the whole **App**.

**Separate passes, each over distinct keys (not per IPA):**

- **Tweak files**, one download per distinct (CRC32, size), into `_state/tweak-files.jsonl`:
  - SHA-256
  - Mach-O install name and `loads`
  - a short list of **embedded strings of interest**: `https://` URLs, and short strings containing the file's own name or a version number

  Strings containing `/Users/`, a home path or an email address are dropped, because build paths carry personal names. The file itself is never kept. This is where "main tweak or helper", tweak versions and what `blatantspatch` actually is come from.
- **Settings bundles**, one download per distinct plist (CRC32, size). Keep the setting labels (PreferenceLoader-style `Root.plist` `items[].label`). Where a label is a key, look it up in the bundle's English `.strings` file. That needs a small old-style `.strings` parser (UTF-8 and UTF-16), because `src/plist.js` reads XML and binary only. This gives the **feature list**.
- **Extension types**, one read per (real bundle ID, extension folder name), into `_state/extension-types.json`. Keep `NSExtension.NSExtensionPointIdentifier`, mapped to a label in code: Widget, Share, Notification service, Notification content, Keyboard, Safari extension, Siri, Screen broadcast… Unknown points become "Other". Extensions of one app are the same across versions and **Sources**, so this is a few thousand reads, done once.
- **App icons**, the newest verified build of each **App** (~3,400). Pick the largest iPhone icon named in `iconFiles` and convert Apple's altered PNG (CgBI) to a standard PNG with `zlib`. Store it as `_state/app-icons/<real bundle ID>.png`.

### How the new facts are used

**In the Facts Summary** (replaces the layout in *docs/design.md* *Facts Summary*):

```
⚠ Source says: TrollStore/Jailbreak only
⚠ <changed bundle ID note, derived-ID Variants only>
• Tweaks: YTLite 5.2, YouPiP
• Features: Background playback, Hide Shorts, Download videos… and 40 more
• Extensions: 2 widgets, Share, Notifications · uses 5 App IDs
• iOS 15.0 or later · iPhone, iPad
✔ Verified from the IPA · ipa-sources.aadityajain.dev
──────────
<the Source's own description>
```

- **Warnings come first**, and only when they apply:
  - unverified, could not be verified, damaged zip, unchecked
  - TrollStore/Jailbreak only
  - not made for iPhone
  - the changed bundle ID note

  The failure lines ("Not yet verified", "Could not be verified") stay at the top, because they say the lines below came from the **Source**.
- **Changed bundle ID note**, only on **Variants** with a derived **Variant ID**. Wording to settle in the ticket, along these lines: "⚠ Listed under a changed bundle ID, so each tweaked version of this app is listed and updated separately. AltStore can't install it. In SideStore turn off Settings → Advanced → Bundle Identifier Check; in other apps turn off any similar bundle ID check."
- **Tweaks:** main tweaks only, once `loads` and the tweak files are known: helpers are left out, and a version is shown where one is known. Maker patches (for example `blatantspatch`, once its tweak file shows what it does) are not listed as tweaks. The **Fingerprint** is **not** changed (see Non-goals).
- **Features:** from settings bundles, at most 8, then "and N more". Left out when there is no settings bundle.
- **Extensions:** types instead of folder names, plus "uses N App IDs" (N = 1 + extension count). The App ID count matters on a free Apple ID: 10 App IDs per 7 days, and uninstalling does not give them back.
- **iOS line:** "iOS 15.0 or later · iPhone, iPad".
- **Tweak updated:** a line on a version where, compared with the next older build of the same **Variant** with the same app `version` and `buildVersion`, a tweak file's checksum changed.
- **Footer:** "✔ Verified from the IPA · ipa-sources.aadityajain.dev" ("Partly verified…" for file-list-only builds).
- **Dropped:** "Installs as" and "Size". Stores already show size from `size`, and the raw bundle ID gives the user nothing to act on.
- **Never shown:** encryption, the program's minimum iOS, device capabilities, permissions, App Store name, developer and genre.

**In Source Files:**

- `iconURL`: our extracted icon is used **only** when the **Entry** gives no icon. A **Source**'s own icon is never replaced. Only icons actually used this way are copied to `site/app-icons/`.
- `category`: from the App Store genre, through [source-categories](../source-categories/spec.md). It is always one of the eight lowercase values, or absent.
- `appPermissions`: **never written**. Without entitlements, AltStore's warning stays anyway, and an empty usage description would reject the whole Source File in AltStore and SideStore.

**Kept for future website features** (each gets its own spec later):

- **App search:**
  - by name, official bundle ID, or a pasted App Store link (`id878783582` → `itemId`), returning every mod and **Variant** of that app
  - official name, developer, genre and icon on each result
  - runs in the browser over a JSON index, so the site stays static
- **Tweak stats page:**
  - a ranking counted per distinct tweak build; a name with hundreds of checksums is one maker's patch, not one tweak
  - categories: app tweak, unlocker, sideload fix, ad blocker, maker patch
  - hand-written descriptions in a `tweaks.json` for the top 30–50 tweaks (about 75% of tweaked builds), and automatic feature lists for the rest
- **Developer pages:** the original developers whose apps we have mods of, from `artistName`.
- **Source quality figures:** dead links, damaged builds, how often the JSON was wrong.
- **A "what's new" feed.**
- **Dates:** "Not updated since" per **Source** and per **App**; "newer version in Source X"; spotting a build rebuilt under the same version; tweak trends over time; a fallback or a report flag when an **Entry**'s `versionDate` is missing or far from the IPA's dates. The IPA's dates never silently replace `versionDate`, because version order depends on it.
- **Stored as evidence only:** `encrypted`, the program's `minOS`, `requiredCapabilities`, `permissions`. A later "asks for more than the plain app" warning would use `permissions`.

### Facts version and the re-read

- Every new record carries `factsVersion: 2`. Records without it are version 1.
- `npm run seed` treats an `ok` record below the current version as work, after never-tried URLs and due retries. A version 1 record stays in use until its version 2 record replaces it, so a half-finished re-read never loses facts.
- The daily Actions run reads **new** IPAs at version 2. It **never** upgrades old records: the full read stays local (see [docs/github-limits.md](../../docs/github-limits.md)). The separate passes (tweak files, settings bundles, extension types, icons) handle new keys on Actions within their own per-run budgets in `config.json`.
- Merging records (`pickRecord`, `seed:download`): between two `ok` records the higher `factsVersion` wins, then the newer read.
- The seed report gains a line for records still below the current version.
- The full re-read (step 17) runs only after `_state` has moved to the private data repository (a separate spec), so the richest data is never public.

## Non-goals

- **The Fingerprint does not change**: it keeps using `libraries` as today. Whether frameworks, bundles or `loads` should join it is decided after the re-read data is in. It is a published-identity change and needs the carry-over plan in *Variant ID*.
- No entitlements: they sit in the code signature at the end of the compressed main program, which means downloading the whole program. Judged not worth it.
- No framework `Info.plist` reads (tweak versions from framework folders), for now. Decide after the re-read shows how common framework tweaks are.
- No comparison with the unmodified build yet. Decide after the data shows how often a plain build of the exact same version exists. It would be limited to structure and `loads`, and only when 2+ unrelated plain copies agree, because app thinning and re-signing make file checksums differ between two genuine copies.
- Not kept: Watch apps, App Clips, languages, size breakdown, signing state, SDK and Xcode keys, `CFBundleSupportedPlatforms`, signing-tool keys, `embedded.mobileprovision`, `iTunesArtwork`.
- No website features in this spec.

## Risks

- **Cost of the re-read.** The first seed took about 9 hours. Version 2 adds one range request per IPA for the main program, plus one when `iTunesMetadata.plist` exists, plus the separate passes. Ticket 02 measures this on a sample before anything is built.
- **Facts store size.** New fields grow `_state/ipa-facts.jsonl` (8.8 MB today). `frameworks` is kept as names only, with no checksums, to limit this. Ticket 02 estimates the size.
- **Icon size.** About 3,400 PNGs at 20–40 KB is 70–140 MB in the `publish` branch history. If ticket 02 confirms that, store only icons a Source File uses, and fetch the rest when the search spec needs them.
- **Fat binaries.** An arm64 slice far into a fat binary needs a big inflate. Cap it, and record `unread`.
- **Settings built in code.** Some tweaks (possibly YTLite) build their settings screen in code and ship no `Root.plist`. Their feature list would be empty. Ticket 02 measures how many.
- **Untrusted data.** Every new parser (Mach-O, `.strings`, CgBI PNG) handles third-party bytes. Each is capped in size, only parses and never executes, like the `Info.plist` reader.

## Rules this must keep

- Never change a published identity: Fingerprints, **Variant IDs** and real-ID choices stay as they are.
- The IPA's facts win over the JSON, as today.
- No filtering by age, iOS version or device. Builds are labelled, not dropped.
- One invalid app breaks a whole Source File: every new field passes validation.
- Minimal npm dependencies: `zlib`, `crypto` and `node:test` cover all of this.
- Politeness: per-host concurrency, backoff and budgets apply to every new request. The full re-read runs locally.
- `docs/design.md` is updated in the same change as each step. New terms (**Tweak File**, **Settings Bundle**, **Facts version**) go into `GLOSSARY.md` with the first step that uses them.

## Steps

Pure modules (05–09) have no network code and no shared files, so they can be built at the same time as everything else. Steps 10, 11 and 13–16 wire them in.

| # | Step | Blocked by | Status |
| --- | --- | --- | --- |
| 01 | [New Facts Summary layout, from today's data](issues/01-facts-summary-layout.md) | nothing | ready-for-agent |
| 02 | [Sample: measure what IPAs contain](issues/02-sample-ipa-contents.md) | nothing | ready-for-agent |
| 03 | [Facts version and re-read selection](issues/03-facts-version.md) | nothing | ready-for-agent |
| 04 | [Version 2 facts from the file list and Info.plist](issues/04-file-list-and-plist-facts.md) | 03 | ready-for-agent |
| 05 | [Mach-O parser](issues/05-macho-parser.md) | nothing | ready-for-agent |
| 06 | [Strings files and settings labels](issues/06-settings-labels.md) | nothing | ready-for-agent |
| 07 | [Apple's altered PNG to a standard PNG](issues/07-cgbi-png.md) | nothing | ready-for-agent |
| 08 | [Extension point labels](issues/08-extension-points.md) | nothing | ready-for-agent |
| 09 | [Safe keys from iTunesMetadata.plist](issues/09-itunes-metadata-allowlist.md) | nothing | ready-for-agent |
| 10 | [Read the start of the main program](issues/10-main-program-read.md) | 02, 04, 05 | ready-for-agent |
| 11 | [Read iTunesMetadata.plist in the reader](issues/11-itunes-metadata-read.md) | 04, 09 | ready-for-agent |
| 12 | [The distinct-key pass runner](issues/12-pass-runner.md) | 03 | ready-for-agent |
| 13 | [Tweak files pass](issues/13-tweak-files-pass.md) | 02, 04, 05, 12 | ready-for-agent |
| 14 | [Settings bundles pass](issues/14-settings-bundles-pass.md) | 02, 04, 06, 12 | ready-for-agent |
| 15 | [Extension types pass](issues/15-extension-types-pass.md) | 04, 08, 12 | ready-for-agent |
| 16 | [App icons pass](issues/16-app-icons-pass.md) | 02, 04, 07, 12 | ready-for-agent |
| 17 | [Run the re-read and upload it](issues/17-run-reread.md) | 10, 11, 13–16, private-state/04 | ready-for-human |
| 18 | [Facts Summary with the new facts](issues/18-facts-summary-new-facts.md) | 01, 13, 14, 15 | ready-for-agent |

**Waves of parallel work:**

1. **Now:** 01, 02, 03, 05, 06, 07, 08, 09 (eight agents, no shared files).
2. **After 03:** 04 and 12, side by side.
3. **After 04 and 12:** 10, 11, 13, 14, 15, 16. Steps 10 and 11 each add one call to `src/ipa-reader.js`, and 13–16 each register one pass; whichever lands second merges trivially.
4. **Then:** 17 (maintainer), and 18.

## Comments

# IPA re-read: richer facts, read once, and a clearer Facts Summary

Status: ready-for-agent

Agreed in a discussion with the maintainer on 2026-12-27 and triaged the same day. Part of the [roadmap](../roadmap.md); its *Triage decisions* win over this spec. Vocabulary: [GLOSSARY.md](../../GLOSSARY.md). Today's reader: [docs/design.md](../../docs/design.md) *IPA inspection*.

## Goal

1. Collect, in **one** full re-read of every IPA, all the facts we have agreed are worth having. That covers today's **Facts Summary** and the planned website features (app search, tweak stats, developer pages). Everything gets read once, instead of re-reading ~17k IPAs for each new idea.
2. Make the **Facts Summary** shorter and more useful to the person installing the app.

## What is true today

- Each read fetches the zip's file list and `Info.plist`, then keeps 8 facts: size, extension names, library names, bundle ID, minimum iOS, devices, version and build version. Everything else in the file list and `Info.plist` is thrown away.
- `npm run seed` skips every IPA that already has an `ok` record, so running it again collects nothing new.
- The facts store (`_state/ipa-facts.jsonl`) on 2026-12-27: 16,913 IPAs, 16,882 `ok`, 8.13 MB.
- `parseCentralDirectory` (`src/zip.js`) keeps name, method, sizes and offset per file. It drops each file's CRC32 and DOS date and time, which version 2 needs.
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
- **`iTunesMetadata.plist`, on every IPA that has it.** Every version 2 record carries `appStore`: the object below, or `null` when the file is missing or broken (roadmap decision 18). Take only these keys:
  - `itemId` (number): the number in App Store links such as `apps.apple.com/…/id878783582`
  - `softwareVersionBundleId` (string): the official bundle ID
  - `itemName` (string)
  - `artistName` (string) and `artistId` (number): the developer
  - `genre` (string), `genreId` (number) and `subgenres` (a list of `{ genreId: number, genre: string }`, in the plist's order, as [source-categories](../source-categories/spec.md) reads them). Apple's original genre and subgenres are kept as they are; mapping to a Store category happens only when Source Files are written (roadmap decision 22).
  - `releaseDate` (string)

  **Never** read or store anything else from this file. It holds the downloader's Apple ID email, name and purchase details. The raw file is never stored or logged. A version 1 record, `appStore: null` and `genreId: null` all mean "no genre".

**Separate passes, each over distinct keys (not per IPA):**

Every pass record carries `checkedAt` (the read's time), so two copies of a pass store merge by "newer wins" (see [private-state](../private-state/spec.md), *The state files are one list*).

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

  The failure lines ("Not yet verified", "Could not be verified") stay at the top, because they say the lines below came from the **Source**. An unchecked build (its `Info.plist` packed with LZMA) keeps its ⚠ line at the top and gets the "Partly verified" footer (roadmap decision 19).
- **Changed bundle ID note**, only on **Variants** with a derived **Variant ID**. It names AltStore and SideStore only, and does not say other Stores need a change (roadmap decision 19). Wording to settle in ticket 01, along these lines: "⚠ Listed under a changed bundle ID, so each tweaked version of this app is listed and updated separately. AltStore can't install it. In SideStore turn off Settings → Advanced → User Customizations → Bundle Identifier Check."
- **Tweaks:** main tweaks only, once `loads` and the tweak files are known: helpers are left out, and a version is shown where one is known. **No maker-patch rule for now** (roadmap decision 29): every main tweak is listed. Step 20 (on hold) keeps the earlier design for when the full re-read's data is in:

  ```json
  {
    "ignore": { "blatantspatch.dylib": "AppTesters' patch in every build", "sha256:<64 hex>": "reason" },
    "include": { "<file name>": "a real tweak the rule caught" }
  }
  ```

  Each entry is matched by file name or by `sha256:<hash>`, and has a reason. The file always wins over the rule. It is not in `config.json`. The **Fingerprint** is **not** changed (see Non-goals).
- **Features:** from the tweak's own bundle, at most 8, then "and N more": its `Root.plist` labels when it has one, otherwise the feature names in its English `.strings` (roadmap decision 28; step 02 found most tweaks ship only `.strings`). Left out when there is no such bundle.
- **Extensions:** types instead of folder names, plus "uses N App IDs" (N = 1 + extension count). The App ID count matters on a free Apple ID: 10 App IDs per 7 days, and uninstalling does not give them back. **No Extensions line** when the build has none (roadmap decision 19).
- **iOS line:** "iOS 15.0 or later · iPhone, iPad".
- **Tweak updated:** a line on a version where, compared with the next older build of the same **Variant** with the same app `version` and `buildVersion`, a tweak file's checksum changed.
- **Footer:** "✔ Verified from the IPA · ipa-sources.aadityajain.dev" ("Partly verified…" for file-list-only and unchecked builds).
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
  - tweak names, categories and descriptions are all automatic, from the tweak files, settings bundles and `loads`; nothing waits on the maintainer to fill a file. This replaces the hand-written `tweaks.json` agreed earlier (roadmap decision 21).
- **Developer pages:** the original developers whose apps we have mods of, from `artistName`.
- **Source quality figures:** dead links, damaged builds, how often the JSON was wrong.
- **A "what's new" feed.**
- **Dates:** "Not updated since" per **Source** and per **App**; "newer version in Source X"; spotting a build rebuilt under the same version; tweak trends over time; a fallback or a report flag when an **Entry**'s `versionDate` is missing or far from the IPA's dates. The IPA's dates never silently replace `versionDate`, because version order depends on it.
- **Stored as evidence only:** `encrypted`, the program's `minOS`, `requiredCapabilities`, `permissions`. A later "asks for more than the plain app" warning would use `permissions`.

### Facts version and the re-read

- Every new record carries `factsVersion`. Records without it are version 1.
- `FACTS_VERSION` stays 1 until steps 10 and 11 have both landed; whichever lands second sets it to 2. Until then, tests inject version 2 (roadmap decision 17). So no daily run marks a record as version 2 before it has `main` and `appStore`.
- `npm run seed` treats an `ok` record below the current version as work, after never-tried URLs and due retries. A version 1 record stays in use until its version 2 record replaces it, so a half-finished re-read never loses facts.
- The daily Actions run reads **new** IPAs at the current version. It **never** upgrades old records: the full read stays local (see [docs/github-limits.md](../../docs/github-limits.md)). The separate passes (tweak files, settings bundles, extension types, icons) handle new keys on Actions within their own per-run budgets in `config.json` (`passes.<name>.maxPerRun`, step 12).
- Merging records (`pickRecord`, `seed:download`): between two `ok` records the higher `factsVersion` wins, then the newer read.
- The seed report gains a line for records still below the current version.
- The full re-read (step 17) runs only after `_state` has moved to the **Backend** ([private-state](../private-state/spec.md) 04 and 06), so the richest data is never public. The **Backend** is first filled with a copy of all of `_state` from `publish`, so **Variant IDs** and real-ID choices carry over exactly (roadmap decision 13).

## Non-goals

- **The Fingerprint does not change**: it keeps using `libraries` as today. Whether frameworks, bundles or `loads` should join it is decided after the re-read data is in. It is a published-identity change and needs the carry-over plan in *Variant ID*.
- No entitlements: they sit in the code signature at the end of the compressed main program, which means downloading the whole program. Judged not worth it.
- No framework `Info.plist` reads (tweak versions from framework folders), for now. Decide after the re-read shows how common framework tweaks are.
- No comparison with the unmodified build yet. Decide after the data shows how often a plain build of the exact same version exists. It would be limited to structure and `loads`, and only when 2+ unrelated plain copies agree, because app thinning and re-signing make file checksums differ between two genuine copies.
- Not kept: Watch apps, App Clips, languages, size breakdown, signing state, SDK and Xcode keys, `CFBundleSupportedPlatforms`, signing-tool keys, `embedded.mobileprovision`, `iTunesArtwork`.
- No website features in this spec.

## Risks

- **Cost of the re-read.** The first seed took about 9 hours. Version 2 adds one range request per IPA for the main program, plus one when `iTunesMetadata.plist` exists, plus the separate passes. Ticket 02 measures this on a sample before anything is built.
- **Facts store size.** New fields grow `_state/ipa-facts.jsonl` (8.13 MB today). `frameworks` is kept as names only, with no checksums, to limit this. Ticket 02 estimates the size.
- **Icon size.** About 3,400 PNGs at 20–40 KB is 70–140 MB in the **Backend**'s history (a private repository, with the same 1 GB guidance), plus the icons a Source File uses in `publish`. If ticket 02 shows that is too much, store only icons a Source File uses, and fetch the rest when the search spec needs them.
- **Maker-patch rule.** A fixed threshold can catch a real tweak or miss a patch. `tweak-overrides.json` corrects either way, and ticket 17 reviews the list after the real run.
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
- `docs/design.md` is updated in the same change as each step. New terms go into `GLOSSARY.md` with the first step that uses them: **Facts version** (03), **Tweak File** (04), **Settings Bundle** (06), **Maker Patch** (20).

## Steps

Pure modules (05–09) have no network code and no shared files, so they can be built at the same time as everything else. Steps 10, 11 and 13–16 wire them in.

| # | Step | Blocked by | Status |
| --- | --- | --- | --- |
| 01 | New Facts Summary layout, from today's data | nothing | done 2026-12-27 ([closed](../closed.md)) |
| 02 | Sample: measure what IPAs contain | nothing (runs before private-state/04 merges) | done 2026-12-27 ([closed](../closed.md)) |
| 03 | Facts version and re-read selection | nothing | done 2026-12-27 ([closed](../closed.md)) |
| 04 | Version 2 facts from the file list and Info.plist | 03 | done 2026-12-27 ([closed](../closed.md)) |
| 05 | Mach-O parser | nothing | done 2026-12-27 ([closed](../closed.md)) |
| 06 | Strings files and settings labels | nothing | done 2026-12-27 ([closed](../closed.md)) |
| 07 | Apple's altered PNG to a standard PNG | nothing | done 2026-12-27 ([closed](../closed.md)) |
| 08 | Extension point labels | nothing | done 2026-12-27 ([closed](../closed.md)) |
| 09 | Safe keys from iTunesMetadata.plist | nothing | done 2026-12-27 ([closed](../closed.md)) |
| 10 | Read the start of the main program | 02, 04, 05, 19 | done 2026-12-27 ([closed](../closed.md)) |
| 11 | Read iTunesMetadata.plist in the reader | 04, 09, 19 | done 2026-12-27 ([closed](../closed.md)) |
| 12 | The distinct-key pass runner | 03, private-state/05 | done 2026-12-27 ([closed](../closed.md)) |
| 13 | Tweak files pass | 02, 04, 05, 12, 19 | done 2026-12-27 ([closed](../closed.md)) |
| 14 | Settings bundles pass | 02, 04, 06, 12, 19 | done 2026-12-27 ([closed](../closed.md)) |
| 15 | Extension types pass | 04, 08, 12, 19 | done 2026-12-27 ([closed](../closed.md)) |
| 16 | App icons pass | 02, 04, 07, 12, 19 | done 2026-12-27 ([closed](../closed.md)) |
| 17 | Run the re-read and upload it | 10, 11, 13–16, 22, private-state/04 | done 2026-12-28 ([closed.md](../closed.md)) |
| 18 | Facts Summary with the new facts | 01, 10, 13, 14, 15 | done 2026-12-27 ([closed](../closed.md)) |
| 19 | Read one file from the zip | nothing | done 2026-12-27 ([closed](../closed.md)) |
| 20 | [Maker patches and `tweak-overrides.json`](issues/20-maker-patches.md) | 13 | needs-triage (on hold, decision 29) |
| 21 | Split the facts store into 16 files | nothing | done 2026-12-27 ([closed](../closed.md)) |
| 22 | Split the seed across computers | nothing | done 2026-12-27 ([closed](../closed.md)) |
| 23 | [A host that answered this run is skipped for the run only](issues/23-host-recheck.md) | nothing | ready-for-agent |
| 24 | [A shorter Facts Summary, with the bundle ID](issues/24-shorter-summary.md) | nothing | ready-for-agent |

**Waves of parallel work:**

1. **Done (2026-12-27):** 02, 03, 05, 07, 08, 09, 19.
2. **Now:** 01, 04, 06, 21. Then 12, once private-state/05 lands (which waits for 21).
3. **After 04 and 12:** 10, 11, 13, 14, 15, 16. Steps 10 and 11 each add one call to `src/ipa-reader.js`, and 13–16 each register one pass; whichever lands second merges trivially. Whichever of 10 and 11 lands second sets `FACTS_VERSION` to 2.
4. **Then:** 17 (maintainer), and 18. Step 20 is on hold (decision 29).

## Comments

> *This was generated by AI during triage.*

- `FACTS_VERSION` stays 1 until 10 and 11 both land; tests inject the version (decision 17). Every version 2 record carries `appStore` (`null` when absent or broken), read on every IPA; 09 states field types (decision 18).
- Facts Summary: no Extensions line when none, unchecked builds get the ⚠ line and the "Partly verified" footer, and the bundle ID note names SideStore's *User Customizations → Bundle Identifier Check* only (decision 19).
- Maker patches are found automatically, corrected by `tweak-overrides.json` at the root (new step 20, used by 18); tweak names, categories and descriptions are automatic, replacing the hand-written `tweaks.json` (decisions 20, 21). Apple's original genre and subgenres stay in the facts (decision 22).
- `readZipEntry` split out of 04 into new step 19; 04 also changes `src/zip.js`. 12 now waits for private-state/05 and adds `checkedAt` and its stores to the state-file list (decision 11). 18 also waits for 10.
- The re-read data lives in the **Backend**, filled from `publish` first (decisions 9, 13).

### Sample of 50 IPAs (step 02, 2026-12-27)

> *This was generated by AI.*

50 IPAs (38 tweaked) across the biggest 12 **Sources** and the rest, weighted back to the 16,933 `ok` records, so percentages are rough (±10 points or more). No read failed: 189 requests, 22 MB. Script: `scripts/sample-ipa-contents.js`; full report in `.cache/sample-report.md` on the machine that ran it.

**Cost of the re-read**

| per IPA | requests | bytes |
| --- | --- | --- |
| today | 3.73 | 436 kB |
| version 2, 256 KB cap on the main program | 4.73 | 680 kB |
| version 2, 32 KB cap | 4.73 | 469 kB |

- 16,933 extra requests; 4.1 GB extra (11.5 GB in all), or 0.6 GB extra (7.9 GB in all) with a 32 KB cap.
- Time: about 11 h if the hosts limit it as they did the first seed (9 h, ×1.27 requests). The sample's own latencies allow 1.6 h, so plan for 11 h. The separate passes come on top.
- Tweak files pass: about 10,000–15,000 distinct `.dylib` files, 9–13 GB compressed (854 kB each on average; 40,352 files and 34.5 GB if none repeated).

**What the builds contain**

- Frameworks: 98% of builds have some (median 8, max 80). Injected ones (CydiaSubstrate) are in 33%. A tweak shipped as a framework: only iGameGod, 3 of 50.
- `.dylib` outside the two folders: 1 of 50, and it was CydiaSubstrate's own.
- Settings bundles: a `Root.plist` in 2 of 50, both from SDKs; 1 of 38 tweaked builds. 4 of 50 have a tweak's own bundle (`YTLite.bundle`, `YouPiP.bundle`…) with English `.strings` and **no** `Root.plist`. 11% have Apple's `Settings.bundle`, which is not a tweak's screen and must be left out.
- `iTunesMetadata.plist`: **0 of 50** (and nowhere else in the zip), so probably under 6% of builds.
- Icons: a loose PNG named by `Info.plist` in 49 of 50; none were `Assets.car` only. Median 8 kB, weighted mean 31 kB: about 3,357 icons, 103 MB, or 36 MB without icons over 200 kB (4 of 50, up to 911 kB). Sizes are as stored in the zip; step 07's filter 0 would make them bigger (not measured).
- Main program: deflate in all 50; median 12 MB compressed, max 180 MB. In the 10 read, 1 was fat, with arm64 at 901 KB; the other 9 needed at most 4.2 kB compressed for all load commands. The handful favoured low minimum iOS, where fat binaries are (7.4% of builds are below iOS 11).
- Maker patches: `blatantspatch.dylib` had **2 distinct contents across 11 Apps**. `zxpluginsinject.dylib`: 1 across 8. 35 names are in 20 or more Apps.
- Facts store: today 8.2 MB. As specified it grows to **109 MB, over GitHub's 100 MiB file limit**; bundle `Info.plist` files (34 per build) are the bulk. Without them and `*.lproj` plists: 53 MB. With only `.dylib` and `Root.plist`: 43 MB.

**Spec decisions these change**

1. **`tweakFiles` (step 04):** must be narrowed. Suggested: every `.dylib`, plus `.plist` files only in bundles that hold a `Root.plist` (never `Settings.bundle`): about 43 MB.
2. **Feature list (steps 06, 14, 18):** `Root.plist` alone gives almost nothing. Either read the English `.strings` of a tweak's own bundle, or drop the Features line.
3. **Maker-patch rule (step 20):** 20 contents in 20 Apps does not catch `blatantspatch`. Suggested: list it in `tweak-overrides.json` `ignore` from the start, or change the rule.
4. **App Store facts (step 11, [source-categories](../source-categories/spec.md)):** nearly every record will have `appStore: null`, so categories, App Store link search and developer pages get almost no data from the IPAs.
5. **Main program cap (step 10):** 32 KB instead of 256 KB saves 3.5 GB. A fat binary with arm64 past the cap stays `unread` (the one seen is past 256 KB too).
6. **Icons (step 16):** 100 MB fits the **Backend**. Skipping icons over 200 kB, or keeping only those a **Source File** uses, would shrink it.
7. **Framework `Info.plist` reads (non-goal):** stays a non-goal; framework tweaks are rare.

### Decisions after the sample (2026-12-27)

> *This was generated by AI during triage.*

The maintainer's answers to the sample's questions, roadmap decisions 27–32:

- `tweakFiles` keeps every `.dylib` plus the `Root.plist` and English `.strings` of a tweak's own bundle (step 04), and the facts store is split into 16 files (new step 21).
- Features come from a tweak's own bundle: `Root.plist` labels, otherwise the feature names in its English `.strings` (steps 06, 14).
- No maker-patch rule for now; step 20 is on hold and 18 lists every main tweak.
- `iTunesMetadata.plist` is still read on every IPA, though rare; a later App Store lookup by bundle ID may fill the gaps (roadmap *Future ideas*).
- Main program cap: 32 KB (step 10).
- Notes from the built steps folded in: ExtensionKit's identifier key (15), build paths in `loads` and `installName` (13), `parseAppStore` (11).

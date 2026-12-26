# The Aggregate Repo: what is in it

A snapshot of `https://fastsign.dev/repo.json` as of 2026-12-21 (about 20 MB). The numbers will drift; the structure is what matters.

## Shape

- Top level:
  - `name` ("Alan's Gigantic Repo"), `identifier` (`dev.fastsign.repo`), `subtitle`, `sourceURL`, `website`, `iconURL`
  - `META` (`repoName`, `repoIcon`)
  - `news` (one cert-seller ad)
  - `userInfo` (`{}`)
  - `apps`
- `apps`: **16,118 Entries**, each with **exactly one** item in `versions[]`. Every version of an app is a separate **Entry**: AppTesters has 10,740 **Entries** for 798 distinct apps, and Fitia alone has 129.
- Fields on every **Entry**:
  - AltStore: `name`, `bundleIdentifier`, `developerName`, `subtitle`, `localizedDescription`, `iconURL`, `tintColor`, `versions[]`
  - legacy flat: `version`, `versionDate`, `size`, `minOSVersion`, `downloadURL`
  - ESign-style: `icon`, `bundleID`, `fullDate` (`YYYYMMDDhhmmss`), `type` (always `1`)
  - Only FastSign's own app has `category`, `screenshots`, `versionDescription` or `buildVersion`.
- `versions[0]` always equals the flat fields.
- `minOSVersion` is a **minimum**. Only 148 **Entries** need iOS 26 or later, and there is no maximum field.
- Dates run from 2018 to 2026, with 9,369 **Entries** from 2026. 6,490 **Entries** were more than a year old.
- No device-family field exists in the JSON; it can only be found by reading the IPA.
- 16,117 descriptions end with an aggregator-added promo: "Get pinged when any of your tweaks update. Free on Discord: https://discord.gg/mnJjP5qJRC".
- One **Entry** reports `size` 2,147,483,647, a capped placeholder; the real file is about 2.5 GB.

## Sources

- **There is no source field.** `developerName` has 762 distinct values. They mix **Source** names, real **Developers**, and merged lists such as "AppDB / DPixel / zxcvbn's tweaked IPAs / …".
- The fastsign.dev homepage lists **73 live Sources** in three groups (its group counts add up to 75):
  - 60 repositories, each with its own feed URL
  - 14 Telegram channels
  - 1 website (ipaomtk.com)
- **Download Origins** that identify **Sources** reliably:
  - `fastsign.dev/d/<token>/<handle>/…`: Telegram channels proxied by fastsign. The `<token>` is the same for every file in one snapshot and changes about daily (6 tokens in 6 days of runs; one token was seen for 7.5 hours, so the interval is not exactly known). A HEAD request on an old token's file still answered 200 on 2026-12-26, but whether old links keep downloading is not verified. The hourly token monitor now measures both: its `token-log` branch (see [docs/design.md](design.md) *Workflow*) records each change and whether the previous token still downloaded, so read the real interval there. Never key anything by the raw URL: use the **Facts key**. The handle maps 1:1 to the channel:
    - `iosdecrypted` 597
    - `sa1y0miii` 410
    - `kamohacks` 374
    - `ipavault` 193
    - `ipa-dark` 163
    - `riftysipalibrary` 127
    - `tdmbest-ipas` 54
    - `blatants` 34
    - `scholars-lounge` 33
    - `glesign` 22
    - `spyg-vault` 7
    - `ciesipas` 7
    - `binnichtaktivsipas` 6
    - `compiledipas` 2
  - GitHub `owner/repo`:
    - `apptesters-org/AppTesters_Repo` 10,740
    - `Neoncat-OG/TrollStore-IPAs` 1,803
    - `swaggyP36000/TrollStore-IPAs` 491
    - `OwO-Network/Repo` 180
    - `WuXu1/WuXu1.github.io` 18
    - `QuarkSources/…` 14
    - `dvntm0/AltStore` 13
    - …
  - Hosts:
    - `ipa.cypwn.xyz` 302
    - `repo.ballermc.com` (TubeVault) 202
    - `bunduuk.github.io` 11
    - `cdn.altstore.io` 10
    - `source.ryuksign.com` 9
    - …
  - About 220 **Entries** point at an app's own GitHub releases (`utmapp/UTM`, `Provenance-Emu/Provenance`, …), and their **Source** can't be told from the URL. Since 2026-12-22 they go to one **Developer Source** per GitHub owner (239 **Entries** from 190 owners that day).

## Apps, Variants and repeats

- Grouping by (Download Origin, bundle ID) gives 3,569 **Apps**.
- 149 **Apps** contain differently named **Entries**, 2,706 **Entries** in all. Examples:
  - TubeVault's ~100 YouTube **Entries**: YTPlus, YTKACE, YouMod, Cercube, MaxTube, uYouEnhanced, and even a YouTube Music tweak (YTMACE)
  - Neoncat's 171 Instagram **Entries** across 12 tweaks: InstagramNyx ×50, InstaRocketCracked ×49, InstagramRocket ×20, …
- 681 **Entries** repeat a version number already present in their **App**.

## Build Markers seen

| Marker | Approx. count | Where | Example |
|---|---|---|---|
| No Plugins / no extensions | 33 in names, **23 only in file name or description** | name, file name, description | "RyukGram (No Plugins)"; `Apollo Reborn 4.2.1 No Plugins.ipa` named just "Apollo" |
| Patched / Not Patched | 64 / 17 | name | "Retrine (v1.0.4 Beta 1 - Not Patched) IPAVault" |
| Older-iOS builds | 82 | name | "… iOS 15+", "Legacy Support", "Downgraded to 21.24.3" |
| TrollStore / jailbreak only | 251 | name, subtitle, file name | "TrollStore/Jailbreak only", `LocSim_1.4.1k_TS` |
| Clone | a few | name | "RyukGram (Duplicate, iOS 15)" |
| Base vs extras | 9+ | name | "YouTube (YTPlus 6.0.3 base)" |
| Builder | many | name, library names | "(IPAVault)", "(mrdrvt99)", `blatantsPatch.dylib`, `Tg_Sa1y0miii26.dylib` |
| Style / architecture | rare | name, file name | "Liquid Glass", `arm64e` |

TrollStore only works up to iOS 17.0, and there is no public jailbreak for iOS 27, so builds marked TrollStore-only can't be installed on current iPhones.

## Reading IPAs with partial downloads (tested 2026-12-22)

- Hosts tested: GitHub release assets, fastsign.dev, repo.ballermc.com, ipa.cypwn.xyz and cdn.altstore.io. All of them support range requests, except fastsign.dev's own builds: those ignore ranges and have no `Content-Length` on `HEAD`, so they are read whole (up to 100 MB). GitHub needs an explicit `bytes=a-b` range after a `HEAD`; a suffix range gets HTTP 501.
- 40 random **Entries**: **40/40 read**, averaging **415 KB** (median 291 KB, max 3.4 MB) and about 1.9 s each. 35 had injected libraries and 31 had extensions.
- `Info.plist` is 4–11 KB, in XML or binary plist format, and contains `UIDeviceFamily`, `MinimumOSVersion` and `CFBundleIdentifier`.
- Typical injected libraries:
  - tweak libraries: `YTKACE.dylib`, `YTLite.dylib`, `spotifyglass.dylib`, `Rocket.dylib`
  - builder patches: `blatantsPatch.dylib`, `RocketCracknowesr1.dylib`
  - generic helpers: `zxPluginsInject`, `libsubstrate`, `sideloadKeychainfix1/2`, `CachefixPatch`, `Sideloadbypass1/2`, `FilePickerFix`, `StopReviews`, `FixCrash1/2`

## The first full IPA read (seed, 2026-12-21/22)

Read over about 9 hours on two computers. GitHub reads ran at about 100 a minute. The **Aggregate Repo** had 16,155 **Entries** (16,149 distinct download URLs) by then. The facts store holds 18,215 records, because URLs that left the **Aggregate Repo** keep theirs.

- **Read**: 18,135 ok, 80 failed. The IPAs add up to about 2.5 TB (median 118 MB), of which only the zip file lists and Info.plists were downloaded.
- **Contents**: 16,827 IPAs have injected libraries and 12,607 have extensions.
- **Devices** (`UIDeviceFamily`): iPhone and iPad 14,663 · iPhone only 3,131 · also Apple TV 307 · iPad only 28.
- **Minimum iOS**: below 14: 3,560 · 14–15: 6,754 · 16–17: 6,204 · 18 or later: 1,548.
- **Values the IPA corrected** (trial build on these results): bundle ID 416, version 10, minimum iOS 9, size 7.
- **Failures** (80):
  - 44 TrollStore apps from `Neoncat-OG/TrollStore-IPAs` pack their Info.plist with LZMA (zip method 14). They are published as unchecked.
  - 11 AppTesters builds have damaged zip offsets (the file list or Info.plist is not where the zip says; the one downloaded whole carries `blatantsPatch.dylib`). They failed before damaged zips were read leniently, and are read that way on their next retry.
  - 18 are not zips at all (`ipa.cypwn.xyz` 5, Neoncat 6, `files.ipaspot.app` 3, SharePoint 2, `bsdbrawl.com` 1, `git.ryujinx.app` 1), 3 return 404, 1 has no Info.plist, and 3 more have unreadable zip indexes.
- **Damaged zips read leniently**: 6 (5 Neoncat tweaks, 1 fastsign build), published with a note.
- **Hosts some networks block**: `release-assets.githubusercontent.com` (all GitHub release downloads) and `files.catbox.moe`. The seed finished on another network.

## JSON size and speed

| | Raw | gzip | Parse (desktop) |
|---|---|---|---|
| Minified | 20.4 MB | 1.75 MB | 57 ms |
| Pretty (2 spaces) | 24.4 MB | 1.86 MB | 102 ms |

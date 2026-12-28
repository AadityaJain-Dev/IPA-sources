# GitHub releases Bridge: a separate project that publishes developers' GitHub releases as a feed

Status: ready-for-human

> **Moved out of IPA-sources (2026-12-27, roadmap decision 6).** Reading GitHub releases is no longer built in IPA-sources. It becomes a **Bridge** in its own repository: it reads `wanted/github.json` from IPA-sources and publishes an AltStore-format feed, which is then submitted to IPA-sources like any other feed. This spec stays here, `ready-for-human`, until the maintainer moves it.

Written 2026-12-22 (from direct-sources part 1). Kept in IPA-sources so it can be copied to its own repository or handed to someone; **nothing here is built in IPA-sources**. See IPA-sources' [roadmap](../roadmap.md) for how it fits. Facts: `docs/other-sources.md`, section 3, in IPA-sources' git history (deleted 2026-12-28).

## Terms (so this spec stands alone)

- **IPA-sources**: the project that splits Alan's Gigantic Repo (`https://fastsign.dev/repo.json`, the *Aggregate Repo*) into one catalog per upstream *Source*, and checks every IPA with partial downloads. It reads AltStore-format feeds only.
- **Source**: who published a build: here, a GitHub repository owner. IPA-sources puts a build linking to `github.com/<owner>/…` in that owner's *Developer Source* (`github-<owner>`), unless a hand-written rule names it.
- **Entry**: one version of one app, in the AltStore feed shape: app fields with exactly one item in `versions[]` and a `downloadURL`.
- **Bridge**: an AltStore-format feed, published outside IPA-sources, for something on one of its **Wanted Lists**. Once added to IPA-sources it is an ordinary feed: no special label and no separate approval.
- **Wanted List**: a file in IPA-sources listing what has no feed yet. `wanted/github.json` is a sorted JSON array of `owner/repo` strings, open to anyone's pull request.
- **AltStore-format feed**: JSON with `name`, `identifier`, and `apps[]`, each app with `bundleIdentifier`, `name`, `developerName`, `iconURL`, `localizedDescription` and `versions[]` (`version`, `buildVersion`, `date`, `downloadURL`, `size`, `minOSVersion`, `localizedDescription`).

## Goal

Publish one AltStore-format feed of the IPAs that developers ship on GitHub, for every repository on IPA-sources' `wanted/github.json`. Reading GitHub's documented releases API is JSON, and every `downloadURL` is the developer's own GitHub file, so this project hosts nothing.

## What was known (measured 2026-12-22)

> **Reviewer note (2026-12-27): this table is stale. Re-measure before building.** On 2026-12-26 the Aggregate Repo already had **Entries** from 10 of the 16 owners listed as absent: viktor-svirsky, G-Ray, tfourj, TheVolecitor, akashdh11, Spyou, mongoosemonke504, snozxyx, RyanYuuki and JellyBookOrg. Swipterm is present as v0.2.1, and the reused `nightly` tag that is present belongs to `swipt-automation/swipt`, not Swipterm.

17 apps published IPAs on GitHub and the Aggregate Repo had none of them:

| App | Repository | Shape | Newest IPA |
| --- | --- | --- | --- |
| Tether | `viktor-svirsky/tether` | releases | v1.16.1, 2026-12-19 |
| Ferry | `c12n/ferry` | releases | v1.4.0, 2026-12-20 |
| PikaTorrent | `G-Ray/pikatorrent` | releases (some have no IPA) | v0.15.0, 2026-01-11 |
| Minis | `OpenMinis/OpenMinis` | releases, 4 IPAs each (basic / full / group / TrollStore JIT) | ios-v1.17-beta-build16, 2026-12-13 |
| Swipterm | `swipt-automation/Swipterm` | releases, one `nightly` tag reused | nightly, 2026-12-21 |
| PureKFD | `Lrdsnow/PureKFD` | releases, 3 IPAs each | 6.0.2, 2024-11-23 |
| Palladium | `tfourj/Palladium` | releases | v1.5.2, 2026-12-08 |
| SNMessenger | `NguyenASang/SNMessenger` | releases | v2.0.0, 2025-07-29 |
| BeatBoss | `TheVolecitor/BeatBoss` | releases | 2.0.8, 2026-12-21 |
| SkyStream | `akashdh11/skystream` | releases | v2.9.0, 2026-10-17 |
| Zangetsu | `Spyou/Zangetsu` | releases, iOS and Apple TV IPAs | v2.3.8.1, 2026-12-11 |
| NebuloIPTV | `mongoosemonke504/NebuloIPTV` | releases (asset named `OnsideTV_…`) | V3.3.0, 2026-12-18 |
| Tatakai | `snozxyx/tatakai` | releases | v6.4.7, 2026-12-07 |
| AnymeX | `RyanYuuki/AnymeX` | releases (IPA beside APKs) | v3.2.3, 2026-12-20 |
| JellyBook | `JellyBookOrg/JellyBook` | releases, Debug and Release IPAs | v1.4.2, 2026-10-26 |
| Uriel | `Uriel-App/Uriel` | releases (IPA beside APKs) | v1.1.2, 2026-04-27 |
| Ketsu | `appketsu/KETSU-IPA` | one file committed to the repository (`KETSU.ipa`), replaced in place | 44 MB |

- SNMessenger is a tweak injected into Facebook Messenger. It is included: IPA-sources refuses only for technical or malware reasons.
- PureKFD's last release is from 2024-11. It is published, not dropped.

## Design

### Input

- The list of repositories is IPA-sources' `wanted/github.json`, read from its `main` branch each run.
- Per-repository settings live in this project's own config, never in IPA-sources:
  - `shape`: `releases` (default) or `file`, with `path` (an IPA committed to the repository)
  - optional `assets`: a regular expression the asset's file name must match (to drop JellyBook's Debug builds). Without it every `.ipa` asset is taken.
  - optional `name`, `iconURL`, `description`, overriding what the repository gives
- No filtering by device or iOS version: Zangetsu's iOS and Apple TV builds are both published.

### Reading `releases`

- `GET /repos/{repo}/releases`, 100 per page: every page on the first read, then only the first page.
- `If-None-Match` with the saved ETag; a `304` costs no rate limit.
- Use the Actions `GITHUB_TOKEN` (read-only, 1,000 requests an hour) when present; anonymous (60 an hour) is enough for about 20 repositories locally.
- Skip drafts. Keep prereleases, and say so at the start of the version's `localizedDescription` ("Pre-release").

### Reading `file`

- `GET /repos/{repo}/commits?path={path}` lists every commit that changed the file.
- Each commit is one build, downloaded from `https://github.com/{repo}/raw/{sha}/{path}`. That URL never changes.

### A reused tag

A `nightly`-style tag keeps one URL while the file changes. Key such assets by asset `id` and `updated_at` (kept in this project's state). When `updated_at` changes, read the IPA again and replace the version; only the newest build is listed for that URL, because GitHub keeps no older copy.

### Building the Entry

The release does not give the bundle ID or version, so this project reads new assets itself (about 0.4 MB with range requests). It keeps what it read per asset, so an IPA is never read twice.

| Field | From |
| --- | --- |
| `bundleIdentifier`, `version`, `buildVersion`, `minOSVersion`, `size` | the IPA (Info.plist) |
| `name` | the `name` override, else the IPA's display name, else the repository name |
| `developerName` | the repository owner |
| `localizedDescription` | the repository description, then the release notes (markdown kept as plain text, cut at 2,000 characters) |
| `date` | the release's `published_at`, or the commit date |
| `downloadURL` | the asset's `browser_download_url`, or the raw URL at the commit |
| `iconURL` | the `iconURL` override, else `https://github.com/{owner}.png` |

An asset whose IPA cannot be read yet is left out until it can (no bundle ID to group it by), and listed in the run's log.

### Output

- One AltStore-format feed over HTTPS, newest version first in each app, never repeating `version`+`buildVersion` in one app (Stores never sort, and one bad app breaks a whole feed).
- In IPA-sources, every build lands in its owner's **Developer Source** by its `github.com/<owner>/…` link; the feed needs no per-app **Source** field. IPA-sources reads each IPA again, and its facts win.

### Offering it to IPA-sources

Submit the feed URL like any feed: a pull request adding one line to IPA-sources' `feeds.json`, or privately to its maintainer, who keeps it in the **Backend**'s `bridges.json`. The slug follows IPA-sources' slug rules (`github-*` is reserved).

## Non-goals

- No automatic discovery of repositories: the list is `wanted/github.json`, a human decision per line.
- No `.deb` or `.dylib` tweaks (nxnative, iSponsorBlock, SCInsta…): only IPAs.
- No hosting: every link is GitHub's own.

## Risks

- A developer can delete releases. A version whose file 404s is dropped from the next feed; IPA-sources keeps its own archive.

## Rules this must keep

- The IPA's facts win over the tag name.
- Be polite: conditional requests, the token's limits, one repository at a time.

## Steps

| # | Step | Blocked by | Status |
| --- | --- | --- | --- |
| 01 | [Read releases and committed files](issues/01-releases-reader.md) | nothing | ready-for-human |
| 02 | [Build Entries from GitHub assets](issues/02-github-entries.md) | 01 | ready-for-human |
| 03 | [Assets replaced under the same URL](issues/03-reused-tags.md) | 02 | ready-for-human |
| 04 | [Publish the feed and offer it to IPA-sources](issues/04-publish-feed.md) | 03, IPA-sources contributing/07 | ready-for-human |

## Comments

> *This was generated by AI during triage.*

- Reading GitHub releases moves out of IPA-sources into its own repository, as a **Bridge** that reads `wanted/github.json` and publishes a feed (roadmap 5, 6). Spec and tickets are `ready-for-human` until the maintainer moves them.
- Rewritten to stand alone: a *Terms* section; `upstreams/` files, the **Collector** contract, IPA-sources' facts store and Facts Summary are replaced by this project's own config, state and feed.
- Added a reviewer note: the measured table is stale (10 of 16 "absent" owners already in the Aggregate Repo on 2026-12-26). Re-measure first.
- Zangetsu: both iOS and Apple TV builds are published (no filtering by device). Offering the feed = one line in `feeds.json`, or privately (roadmap 2).

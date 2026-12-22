# GitHub Collector: read developers' GitHub releases directly

Status: needs-triage

Written 2026-12-22 (from direct-sources part 1). Part of the [roadmap](../roadmap.md). Vocabulary: [GLOSSARY.md](../../GLOSSARY.md), plus **Upstream** and **Collector** as the roadmap defines them. Facts: [docs/other-sources.md](../../docs/other-sources.md), section 3.

## Goal

Publish apps whose developers ship IPAs on GitHub but that the **Aggregate Repo** does not carry. Reading GitHub's documented releases API is JSON, hosts nothing and links to the developer's own files, so it fits the roadmap's boundary.

## What is true today (measured 2026-12-22)

17 apps publish IPAs on GitHub and the **Aggregate Repo** has none of them:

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

- 16 of the 17 owners have no **Entry** in the **Aggregate Repo**; `swipt-automation` has one, so Swipterm joins its existing **Developer Source**.
- SNMessenger is a tweak injected into Facebook Messenger. It is included: the roadmap's content rule refuses only for technical or malware reasons.
- PureKFD's last release is from 2024-11. It is labelled, not dropped.

## Design

### The `github` Upstream

Fields in `upstreams/<id>.json` (besides the common ones in [collect-step](../collect-step/spec.md)):

- `repo`: `owner/repo`
- `shape`: `releases` (default) or `file`, with `path` (an IPA committed to the repository)
- optional `assets`: a regular expression the asset's file name must match (to drop JellyBook's Debug builds or Zangetsu's Apple TV ones). Without it every `.ipa` asset is taken. Extra builds of one app become **Variants**, or carry a **Build Marker** from the file name, through the existing grouping.
- optional `name`, `iconURL`, `description`, overriding what the repository gives

### Reading `releases`

- `GET /repos/{repo}/releases`, 100 per page: every page on the first read, then only the first page.
- `If-None-Match` with the saved ETag; a `304` costs no rate limit.
- Use the Actions `GITHUB_TOKEN` (read-only, 1,000 requests an hour) when present; anonymous (60 an hour) is enough for about 20 repositories locally.
- Skip drafts. Keep prereleases, and say so in the **Facts Summary** (`• Pre-release`).

### Reading `file`

- `GET /repos/{repo}/commits?path={path}` lists every commit that changed the file.
- Each commit is one build, downloaded from `https://github.com/{repo}/raw/{sha}/{path}`. That URL never changes, so the facts store stays right.

### A reused tag

Swipterm's `nightly` keeps one URL while the file changes. Key such assets by asset `id` and `updated_at` (kept in `_state/upstreams.json`). When `updated_at` changes, inspect the IPA again and replace the **Entry**; the archive keeps one line for the URL, the newest, because GitHub keeps no older copy.

### Building the Entry

The release does not give the bundle ID or version, so the **Collector** inspects new assets itself (about 0.4 MB with range requests). Results go straight into the facts store, so an IPA is never read twice, and they count against `ipaReads.maxPerRun`.

| Field | From |
| --- | --- |
| `bundleIdentifier`, `version`, `buildVersion`, `minOSVersion`, `size` | the IPA (Info.plist) |
| `name` | the `name` override, else the IPA's display name, else the repository name |
| `developerName` | the repository owner |
| `localizedDescription` | the repository description, then the release notes (markdown kept as plain text, cut at 2,000 characters) |
| `versionDate` | the release's `published_at`, or the commit date |
| `downloadURL` | the asset's `browser_download_url`, or the raw URL at the commit |
| `iconURL` | the `iconURL` override, else `https://github.com/{owner}.png` |

An asset whose IPA cannot be read yet is not turned into an **Entry** until it can (no bundle ID to group it by); the report lists it.

### Which Source

Nothing to configure: an **Entry** linking to `github.com/<owner>/…` that matches no rule goes to that owner's **Developer Source** (`github-<owner>`), as today. Nothing moves: new builds only add **Entries**.

## Non-goals

- No automatic discovery of repositories: every **Upstream** is a human decision.
- No `.deb` or `.dylib` tweaks (nxnative, iSponsorBlock, SCInsta…): only IPAs.

## Risks

- A developer can delete releases. Published **Entries** stay while their IPA answers; one that 404s goes the usual `failed` → `unreadable` way.

## Rules this must keep

- The IPA's facts win over the tag name.
- Be polite: conditional requests, the token's limits, the per-host concurrency and budget.

## Steps

| # | Step | Blocked by | Status |
| --- | --- | --- | --- |
| 01 | [Read releases and committed files](issues/01-releases-reader.md) | collect-step/05 | ready-for-agent |
| 02 | [Build Entries from GitHub assets](issues/02-github-entries.md) | 01 | ready-for-agent |
| 03 | [Assets replaced under the same URL](issues/03-reused-tags.md) | 02 | ready-for-agent |
| 04 | [Add the 17 repositories](issues/04-seventeen-apps.md) | 03 | ready-for-agent |

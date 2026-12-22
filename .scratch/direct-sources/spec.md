# Direct sources: read the developers' GitHub releases and feeds the Aggregate Repo misses

Status: needs-triage

Drafted 2026-12-22. Vocabulary: [GLOSSARY.md](../../GLOSSARY.md). The numbers come from [docs/other-sources.md](../../docs/other-sources.md), section 3. This spec stands alone: it does not need [own-collection](../own-collection/spec.md) or [website-scraping](../website-scraping/spec.md), and they do not need it.

[contributed-sources](../contributed-sources/spec.md) depends on this spec: the kind of upstream this spec reads opens to outside contributors once its **Collector** ships.

## Goal

Publish apps that the **Aggregate Repo** does not carry but that are easy to get: their developers publish IPAs on GitHub. Also close the small gaps in feeds it already reads.

## What is missing today

Measured on 2026-12-22, from the iOS sections of the FMHY list.

- **17 apps publish IPAs on GitHub, and the Aggregate Repo has none of them.**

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

- **9 apps are missing from feeds the Aggregate Repo already reads**: VSCO (AppTesters), VSCOPremium (Neoncat), 6 from CyPwn, and Elgato Stream Deck Mobile (driftywinds).
- **Lag**: 274 older AppTesters builds are missing, and the newest build of 14 apps has not arrived.

## Non-goals

- No Telegram channels. The two missing ones (iOSAppsFree, MelonsIPAs) need a Telegram reader, which [own-collection](../own-collection/spec.md) covers.
- No websites without a feed: that is [website-scraping](../website-scraping/spec.md).
- No replacing the **Aggregate Repo**. This adds to it.
- No change to **Source Files**, IPA inspection or **Variants**.

## How it plugs into the pipeline

_This section is the same in all three specs. Whichever spec is built first adds it; the others reuse it._

- A **Collector** is code that reads one kind of upstream (an AltStore-format feed, GitHub releases, a Telegram channel, a website). It returns **Entries** in the shape the **Aggregate Repo** uses: AltStore app fields with exactly one item in `versions[]`, and a `downloadURL`. Add **Collector** to the glossary when the first one lands.
- `config.json` gets a `collectors` list. Each Collector is switched on separately and names the **Source** slugs it feeds.
- **Collect** becomes the pipeline's first step. It runs the **Aggregate Repo** fetch (unless switched off) and every enabled Collector, then merges their **Entries** before *Classify*:
  - Two **Entries** with the same `downloadURL` are one: the Collector's copy wins.
  - A Collector **Entry** may carry `sourceSlug`. *Classify* uses it before the **Download Origin** rules, for files whose link does not show where they came from (re-hosted Telegram files, websites that link to shared file hosts). _This extends ADR-0001, which covers **Aggregate Repo** **Entries** only._ **Entries** without `sourceSlug` are classified exactly as today.
- **One failing Collector never stops the run.** Its last good result (`_state/collected/<collector>.json`) is used instead, and the report says so. The `minEntryRatio` sanity check applies per Collector as well as to the total.
- Every Collector follows the existing politeness rules: per-host concurrency, backoff, `hosts.json`, and the `ipa-sources-bot` User-Agent.

## Design

### 1. GitHub Collector

**Configuration.** A `github` list in `sources.json`, one record per repository:

- `repo`: `owner/repo`
- `shape`: `releases` (default) or `file` (an IPA committed to the repository, with `path`)
- optional `assets`: a regular expression the file name must match, to drop unwanted builds (JellyBook's Debug, Zangetsu's Apple TV). Without it, every `.ipa` asset is taken. Extra builds of one app become **Variants**, or carry a **Build Marker** from the file name, through the existing grouping.
- optional `name`, `iconURL`, `description`, overriding what the repository gives

**Reading `releases`:**

- Use `GET /repos/{repo}/releases` (100 per page; all pages on the first read, then only the first page).
- Send `If-None-Match` with the saved ETag. A `304` costs no rate limit.
- Use the Actions `GITHUB_TOKEN` (1,000 requests an hour) when present. Without it, the 60 an hour of anonymous use is enough for about 20 repositories.
- Skip drafts. Keep prereleases, and say so in the **Facts Summary** ("Pre-release").

**Reading `file`:**

- `GET /repos/{repo}/commits?path={path}` lists every commit that changed the file.
- Each commit is one build, downloaded from `https://github.com/{repo}/raw/{sha}/{path}`. That URL never changes, so the facts store stays correct.

**A reused tag** (Swipterm's `nightly`) keeps the same download URL while the file changes. Key such assets by their asset `id` and `updated_at`:

- When `updated_at` changes, inspect the IPA again and replace the **Entry**.
- Only the newest file stays, because GitHub keeps no older copy.

**Building the Entry.** IPA inspection must run inside the Collector for new assets, because the release does not give the bundle ID or the version. A GitHub asset read costs about 0.4 MB with range requests, and its result goes straight into the facts store, so it is never read twice.

| Field | From |
| --- | --- |
| `bundleIdentifier`, `version`, `buildVersion`, `minOSVersion`, `size` | the IPA (Info.plist) |
| `name` | `name` override, else the IPA's display name, else the repository name |
| `developerName` | the repository owner |
| `localizedDescription` | the repository description, then the release notes (markdown kept as plain text, cut at 2,000 characters) |
| `versionDate` | the release's `published_at`, or the commit date |
| `downloadURL` | the asset's `browser_download_url`, or the raw URL at the commit |
| `iconURL` | `iconURL` override, else `https://github.com/{owner}.png` (always a valid URL, so validation passes) |

**Sources.** There is nothing to configure. An **Entry** that links to `github.com/<owner>/…` and matches no rule already goes to that owner's **Developer Source** (`github-<owner>`; see [the design record](../../docs/design.md) and the 2026-12-22 update to ADR-0001).

- The 17 apps have 17 owners, and none of them is in `sources.json`.
- 16 of those owners have no **Entry** in the **Aggregate Repo**, so each gets a new **Developer Source**.
- `swipt-automation` already has one **Entry** there, so Swipterm joins its existing **Developer Source**.
- No `sourceSlug` is needed, and ADR-0001 holds as it is.
- **Nothing moves.** New builds only add **Entries**: an app never leaves one **Source** for another, so no published identity changes. If an owner is later given a hand-made **Source** in `sources.json`, the usual rule applies: an owner used by exactly one hand-made **Source** goes to it.

### 2. Feed Collector for feeds already in the Aggregate Repo

- Add an optional `feeds` list (feed URLs) to `sources.json` records. Start with AppTesters (`https://repository.apptesters.org/`), Neoncat (`apps_altstore.json`), CyPwn (`cypwn.json`) and driftywinds.
- Read each feed with a plain GET and turn every version into one **Entry**. Classify by **Download Origin** as today, so they land in their existing **Sources**.
- **Entries** that the **Aggregate Repo** also has are merged away by `downloadURL`. AppTesters builds have different URLs in the two, so they also dedupe on bundle ID and version (the AGENTS.md rule).
- This is the same Collector as part 2 of [own-collection](../own-collection/spec.md). Build it once; whichever spec comes first owns it.

### Finding more repositories later

- Apps whose own GitHub releases the **Aggregate Repo** already lists arrive in their **Developer Sources** already. They need no Collector.
- New candidates come from lists such as `dkhamsing/open-source-ios-apps`. Add a repository by hand after checking that its releases hold IPAs. There is no automatic discovery: every new **Source** is a human decision.

## Risks

- **SNMessenger** is a tweak injected into Facebook Messenger, so its IPA is a modified copy of a commercial app. All the other 16 apps are the developers' own work. _Decide:_ include it or not.
- **PureKFD**'s last release is from 2024-11. It still installs, but it may not work on current iOS. Label it, don't drop it: no filtering by age.
- A developer can delete releases. Keep published **Entries** whose IPA still answers. One that answers 404 goes through the usual `failed` → `unreadable` path.

## Rules this must keep (from AGENTS.md)

- Never change a published identity. New builds only add **Entries** to **Developer Sources**, and nothing moves.
- Validate every app before writing.
- Versions newest-first, with no repeated `version`+`buildVersion` in one app.
- The IPA's facts win over the release's tag name.
- Be polite: use conditional requests, and respect the per-host concurrency and budget.

## Done when

- The 17 apps appear in a published **Source File** with verified facts, and update on the next daily run after a new release.
- The 9 missing feed apps appear in their existing **Sources**, and the lag report shows no newest-build gap for the four feeds.
- [the design record](../../docs/design.md) describes the GitHub Collector and the new `sources.json` fields.

## Comments

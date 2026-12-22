# Website scraping: collect IPAs from websites that publish no feed

Status: needs-triage

Drafted 2026-12-22. Vocabulary: [GLOSSARY.md](../../GLOSSARY.md). The site list comes from [docs/other-sources.md](../../docs/other-sources.md). This spec stands alone: it does not need [own-collection](../own-collection/spec.md) or [direct-sources](../direct-sources/spec.md), and they do not need it.

[contributed-sources](../contributed-sources/spec.md) depends on this spec: the kind of upstream this spec reads opens to outside contributors once its **Collector** ships.

## Goal

Publish IPAs from websites that offer downloads but no AltStore-format feed: developers' own sites, and IPA libraries. Each site gets a small adapter that turns its pages into **Entries**.

## The sites, as probed on 2026-12-22

There are 23 candidates: the 14 apps from the FMHY list that are only on their developer's website, and the 9 IPA libraries without a feed. Each front page was fetched once with `ipa-sources-bot`, and its `robots.txt` was read.

**Tier 1: direct `.ipa` links in the page HTML.** Easy, so build these first.

| Site | What the page has |
| --- | --- |
| VyseTV (`vysetv.cc`) | `VyseTV-unsigned.ipa`, `VyseTV-AppleTV-unsigned.ipa` |
| Fly Stream (`flystream.net/apps`) | `/ios.ipa`, `/appletv.ipa` |

**Tier 2: a public API.**

| Site | API |
| --- | --- |
| iOSObscura (`archive.org/details/iOSObscura`) | archive.org's documented metadata API (`/metadata/<item>`) lists every file. It is an archive of old App Store apps, many decrypted with Clutch. |

**Tier 3: no `.ipa` link in the HTML.** These are JavaScript apps, or the downloads sit on other pages. Each needs a short investigation before an adapter can be written.

| Site | Seen |
| --- | --- |
| IPA Archive (`stuffed18.github.io/ipa-archive-updated`) | 4 KB shell page; the data loads from somewhere else |
| AnyIPA (`anyipa.me`) | React app (`/static/js/main.*.js`), behind Cloudflare; decrypted App Store apps |
| ARM Store (`armconverter.com/store`) | JavaScript app (`/assets/index-*.js`); decrypted App Store apps |
| iOSVizor (`iosvizor.com`) | server-rendered; downloads are on each app's page |
| Shiopa Mobile, Shimu (`help.shiopa.com/docs`) | documentation pages; the download links lead elsewhere |
| Eclipse (`eclipsemusic.app`) | no IPA link; may install through a **Store** link |
| Stremio Origin (`stremioorigin.com`) | no IPA link; a GitHub organisation exists |
| Vyla iGo (`vyla.cc/products/go`) | install instructions only |
| PairVPN Hotspot (`pairvpn.com/hotspot`) | no IPA link |

**Out of scope.** Not built, and the reason is recorded so nobody tries again by accident.

| Site | Why |
| --- | --- |
| raincord, aDrama, Fireside, iosBoom, Legacy Store | `robots.txt` disallows everything (`Disallow: /`) |
| 4PDA | answers 403 to us; its files need a forum login |
| PlatinMods | needs an account |
| StrexoPlayer | TestFlight only. TestFlight never hands out an IPA. |

Two apps from the developer-website list turned out to be on GitHub and belong in [direct-sources](../direct-sources/spec.md): Uriel (GitHub releases) and Ketsu (an IPA committed to a GitHub repository).

## Non-goals

- No running of a site's JavaScript and no headless browser. Downloaded content is data, never code (AGENTS.md), and it would need npm dependencies.
- No logins, no accounts, no CAPTCHA or bot-check bypassing. A challenge page counts as a failed run.
- No re-hosting of files: every **Entry** links to the site's own download.
- No Telegram (see [own-collection](../own-collection/spec.md)) and no GitHub (see [direct-sources](../direct-sources/spec.md)).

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

### Website Collector and adapters

- There is one Website Collector, with one adapter per site in `src/collectors/websites/<slug>.js`. An adapter exports `collect(ctx)` and returns **Entries**. `ctx` gives it helpers:
  - `getPage(url)`: a polite GET that checks `robots.txt` first and stops at a bot-check page
  - `links(html, pattern)`: regex link extraction resolved against the page URL
  - `head(url)`: size, `ETag` and `Last-Modified`
  - `meta(html)`: `og:title`, `og:image`, `description` and `apple-touch-icon`
- **No HTML parser dependency.** Adapters use regular expressions on known markup. A site whose markup changes makes its adapter return nothing, and the per-Collector `minEntryRatio` check turns that into a reported failure, not a silently empty **Source File**.
- **`sourceSlug` is required** on every **Entry** from this Collector. Download links often point at shared hosts (MediaFire, Google Drive, archive.org, catbox), and those must not land in **Unclassified** or in another **Source**.

### Politeness, stricter than for feeds

- Read `robots.txt` once per run and per site, and obey it for `ipa-sources-bot` and for `*`. A newly disallowed path stops that adapter.
- One request at a time per site, at least 2 seconds apart. Each adapter has a page budget (`websites.maxPagesPerRun`, default 50).
- Read only pages that changed: send `If-None-Match` and `If-Modified-Since`.
- A bot-check page ("Just a moment", "Attention Required", `cf-chl`) or a 403 stops that site for the run. It backs off like any host in `hosts.json`, and is never worked around.

### Building the Entry

| Field | From |
| --- | --- |
| `bundleIdentifier`, `version`, `buildVersion`, `minOSVersion`, `size` | the IPA, inspected inside the Collector (range requests where the host allows them, otherwise a full read up to the existing 100 MB rule) |
| `name`, `localizedDescription`, `iconURL` | the adapter, from the page (`meta`), or overrides in `sources.json` |
| `developerName` | the site's name |
| `versionDate` | the page or file date if shown, else the day the build was first seen |
| `downloadURL` | the site's link, unchanged |

### Fixed links that change in place

Tier 1 links such as `/ios.ipa` keep the same URL from version to version.

- Key them by URL plus `ETag` or `Last-Modified` (or size when neither is sent). When that changes, inspect the IPA again and replace the **Entry**.
- Only the current build is listed: the site keeps no older copy, and we do not re-host.

### Sources

_Decide:_ how sites become **Sources**. Recommended:

- One **Source** per library site (kind `website`), for example `ipa-archive` and `ios-obscura`.
- One website **Source** per developer site (VyseTV, Fly Stream, …). This matches main, where each host that serves one developer's own builds has its own hand-written **Source**, just as each GitHub owner has a **Developer Source**.

None of these sites has an **Entry** in the **Aggregate Repo** today, so no published identity moves.

## Order of work

1. The Website Collector, its helpers, and the `robots.txt` and bot-check handling, with tests that run against saved copies of pages (`node:test`, fixtures in `test/fixtures/websites/`).
2. Tier 1 adapters: VyseTV, Fly Stream.
3. Tier 2: iOSObscura, through the archive.org metadata API.
4. Tier 3: one investigation ticket per site (`.scratch/website-scraping/issues/NN-<site>.md`). Each answers:
   - Where do the download links come from?
   - Is there a stable public endpoint that robots.txt and the site's terms allow?
   - Is it worth an adapter?

   A site that only works by running its JavaScript or calling an undocumented private API is dropped, and the reason recorded.

## Risks

- **Redistribution.** AnyIPA, ARM Store and iOSObscura offer decrypted copies of App Store apps. Linking to them publishes those links under this project's name. _Decide_ site by site before building their adapter. The developer sites (VyseTV, Fly Stream, …) carry no such risk.
- **Adapters break.** Sites change without notice. The last good result keeps the **Source File** published, the report names the broken adapter, and the fixture tests show what changed.
- **Shared hosts** (MediaFire, Google Drive) may not support range requests, or may need a click-through page. An adapter that cannot reach a direct file link leaves that build out and says so in the report.

## Rules this must keep (from AGENTS.md)

- Validate every app before writing.
- Versions newest-first, with no repeated `version`+`buildVersion` in one app.
- The IPA's facts win over anything the page says.
- No filtering by age, iOS version or device.
- Treat downloaded content as data only: parse it, never execute it.

## Done when

- The Tier 1 and Tier 2 sites appear as published **Source Files** with verified facts, and update daily.
- Every Tier 3 site has an investigation ticket with a decision.
- [the design record](../../docs/design.md) describes the Website Collector, `sourceSlug`, and the stricter politeness rules.

## Comments

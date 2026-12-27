# Website Bridge: a separate project that turns websites without a feed into feeds

Status: ready-for-human

Written 2026-12-22 (from website-scraping). Kept in IPA-sources so it can be copied to its own repository or handed to someone; **nothing here is built in IPA-sources**, whose rules forbid scraping websites. Since triage on 2026-12-27 it is a project of its own (roadmap decision 6). See IPA-sources' [roadmap](../roadmap.md) for how it fits.

## Terms (so this spec stands alone)

- **IPA-sources**: the project that splits Alan's Gigantic Repo (`https://fastsign.dev/repo.json`) into one catalog per upstream *Source*, and checks every IPA with partial downloads. It reads AltStore-format feeds only.
- **Source**: who published a build: here, one website.
- **Entry**: one version of one app, in the AltStore feed shape: app fields with exactly one item in `versions[]` and a `downloadURL`.
- **Wanted List**: a file in IPA-sources listing what has no feed yet. `wanted/websites.json` is a sorted JSON array of sites written with every `.` as `(dot)` and no scheme, so it is never a working link (`www(dot)example(dot)com`, `archive(dot)org/details/iOSObscura`). Anyone may add to it by pull request.
- **Bridge**: an AltStore-format feed, published outside IPA-sources, for something on one of its **Wanted Lists**. Once added to IPA-sources it is an ordinary feed: no special label and no separate approval.
- **Adapter**: the code that turns one site's pages into **Entries**.

## Goal

Publish one AltStore-format feed per website on IPA-sources' `wanted/websites.json` that offers IPA downloads but no feed: developers' own sites and IPA libraries. Each **Entry** links to the site's own download; this project hosts nothing. One feed per site means each site gets its own slug in IPA-sources' `feeds.json`.

## The sites, as probed on 2026-12-22

Each front page was fetched once with `ipa-sources-bot`, and its `robots.txt` read. The list to work from is `wanted/websites.json`; these tables are the first probe of it. Sites are written as the **Wanted List** writes them.

**Tier 1: direct `.ipa` links in the page HTML.** Build these first.

| Site | What the page has |
| --- | --- |
| VyseTV (`vysetv(dot)cc`) | `VyseTV-unsigned.ipa`, `VyseTV-AppleTV-unsigned.ipa` |
| Fly Stream (`flystream(dot)net/apps`) | `/ios.ipa`, `/appletv.ipa` |

**Tier 2: a public API.**

| Site | API |
| --- | --- |
| iOSObscura (`archive(dot)org/details/iOSObscura`) | archive.org's documented metadata API (`/metadata/<item>`) lists every file. Old App Store apps, many decrypted with Clutch. |

**Tier 3: no `.ipa` link in the HTML.** Each needs a short investigation first.

| Site | Seen |
| --- | --- |
| IPA Archive (`stuffed18(dot)github(dot)io/ipa-archive-updated`) | 4 KB shell page; the data loads from somewhere else |
| AnyIPA (`anyipa(dot)me`) | React app, behind Cloudflare; decrypted App Store apps |
| ARM Store (`armconverter(dot)com/store`) | JavaScript app; decrypted App Store apps |
| iOSVizor (`iosvizor(dot)com`) | server-rendered; downloads are on each app's page |
| Shiopa Mobile, Shimu (`help(dot)shiopa(dot)com/docs`) | documentation pages; the download links lead elsewhere |
| Eclipse (`eclipsemusic(dot)app`) | no IPA link; may install through a Store link |
| Stremio Origin (`stremioorigin(dot)com`) | no IPA link; a GitHub organisation exists |
| Vyla iGo (`vyla(dot)cc/products/go`) | install instructions only |
| PairVPN Hotspot (`pairvpn(dot)com/hotspot`) | no IPA link |

**Out of scope**, with the reason, so nobody tries again by accident:

| Site | Why |
| --- | --- |
| raincord, aDrama, Fireside, iosBoom, Legacy Store | `robots.txt` disallows everything |
| 4PDA | answers 403; files need a forum login |
| PlatinMods | needs an account |
| StrexoPlayer | TestFlight only; TestFlight never hands out an IPA |

Uriel and Ketsu turned out to be on GitHub; they belong on `wanted/github.json`, for the GitHub releases Bridge ([github-collector](../github-collector/spec.md)).

## Design

### Input

- Read IPA-sources' `wanted/websites.json` from `main` each run, and turn each entry back into a host and path (`(dot)` → `.`).
- A site on the list without an adapter is skipped and logged; a site with an adapter that is no longer on the list is kept until its feed is removed from IPA-sources.

### Adapters

- One adapter per site, exporting `collect(ctx)` and returning **Entries**. `ctx` gives it:
  - `getPage(url)`: a polite GET that checks `robots.txt` first and stops at a bot-check page
  - `links(html, pattern)`: regex link extraction resolved against the page URL
  - `head(url)`: size, `ETag` and `Last-Modified`
  - `meta(html)`: `og:title`, `og:image`, `description` and `apple-touch-icon`
- An adapter uses only `ctx`: no network or file access of its own, so every adapter is easy to review.
- No HTML parser and no headless browser: regular expressions on known markup. A site whose markup changes makes its adapter return nothing, which is reported, and the last good feed stays published.

### Politeness

- Read `robots.txt` once per run per site and obey it for the project's User-Agent and `*`.
- One request at a time per site, at least 2 seconds apart, at most 50 pages per run per site.
- Conditional requests (`If-None-Match`, `If-Modified-Since`).
- A bot-check page or a 403 stops that site for the run. Never work around it; no logins, no CAPTCHAs.

### Building the Entry

| Field | From |
| --- | --- |
| `bundleIdentifier`, `version`, `buildVersion`, `minOSVersion`, `size` | the IPA, read with range requests where the host allows, else whole up to 100 MB |
| `name`, `localizedDescription`, `iconURL` | the page (`meta`) |
| `developerName` | the site's name |
| `versionDate` | the page or file date if shown, else the day first seen |
| `downloadURL` | the site's link, unchanged |

A fixed link that changes in place (`/ios.ipa`) is keyed by URL plus `ETag` or `Last-Modified` (or size); when that changes, read the IPA again and replace the **Entry**. Only the current build is listed.

### Output

One AltStore-format feed per site over HTTPS, newest version first, never repeating `version`+`buildVersion` in one app.

### Offering it to IPA-sources

Submit each feed URL like any feed: a pull request adding one line to IPA-sources' `feeds.json`, or privately to its maintainer, who keeps it in the **Backend**'s `bridges.json` under the same slug.

## Risks

- Sites change without notice; fixture tests (saved copies of pages) show what changed.
- Shared hosts (MediaFire, Google Drive) may not allow range requests or may need a click-through page; an adapter that cannot reach a direct file link leaves that build out and reports it.

## Steps

| # | Step | Blocked by | Status |
| --- | --- | --- | --- |
| 01 | [The adapter frame, helpers and politeness](issues/01-adapter-frame.md) | IPA-sources contributing/07 | ready-for-human |
| 02 | [VyseTV and Fly Stream](issues/02-tier-1.md) | 01 | ready-for-human |
| 03 | [iOSObscura through archive.org's API](issues/03-tier-2.md) | 01 | ready-for-human |
| 04 | [One investigation per Tier 3 site](issues/04-tier-3-investigations.md) | 01 | ready-for-human |
| 05 | [Offer the feeds to IPA-sources](issues/05-register-in-ipa-sources.md) | 02 | ready-for-human |

## Comments

> *This was generated by AI during triage.*

- A separate project (roadmap 6): spec and tickets are `ready-for-human` until the maintainer moves them.
- The site list now comes from IPA-sources' `wanted/websites.json`, written with `(dot)` so it is never a working link (roadmap 5). The tables here use the same form.
- Step 05 is now an ordinary feed submission: one line in `feeds.json`, or privately into the **Backend**'s `bridges.json` (roadmap 2). No `upstreams/<id>.json`, no approval, no "Listed by" label (roadmap 6).
- One feed per site, so each site maps to one slug in `feeds.json`.

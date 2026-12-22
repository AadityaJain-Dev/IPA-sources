# Website Bridge: a separate project that turns websites without a feed into feeds

Status: needs-triage

Written 2026-12-22 (from website-scraping). Kept in IPA-sources so it can be copied to its own repository or handed to someone; **nothing here is built in IPA-sources**, whose rules forbid scraping websites. See IPA-sources' [roadmap](../roadmap.md) for how it fits.

## Terms (so this spec stands alone)

- **IPA-sources**: the project that splits Alan's Gigantic Repo (`https://fastsign.dev/repo.json`) into one catalog per upstream *Source*, and checks every IPA with partial downloads. It reads JSON only.
- **Source**: who published a build: here, one website.
- **Entry**: one version of one app, in the AltStore feed shape: app fields with exactly one item in `versions[]` and a `downloadURL`.
- **Bridge**: an AltStore-format feed published outside IPA-sources that mirrors something IPA-sources cannot read itself. IPA-sources reads it only after its maintainer approves it, and labels its builds "Listed by <bridge host>" (or "File mirrored by <host>" when it serves the files itself).
- **Adapter**: the code that turns one site's pages into **Entries**.

## Goal

Publish an AltStore-format feed per website that offers IPA downloads but no feed: developers' own sites and IPA libraries. Each **Entry** links to the site's own download; this project hosts nothing.

## The sites, as probed on 2026-12-22

Each front page was fetched once with `ipa-sources-bot`, and its `robots.txt` read.

**Tier 1: direct `.ipa` links in the page HTML.** Build these first.

| Site | What the page has |
| --- | --- |
| VyseTV (`vysetv.cc`) | `VyseTV-unsigned.ipa`, `VyseTV-AppleTV-unsigned.ipa` |
| Fly Stream (`flystream.net/apps`) | `/ios.ipa`, `/appletv.ipa` |

**Tier 2: a public API.**

| Site | API |
| --- | --- |
| iOSObscura (`archive.org/details/iOSObscura`) | archive.org's documented metadata API (`/metadata/<item>`) lists every file. Old App Store apps, many decrypted with Clutch. |

**Tier 3: no `.ipa` link in the HTML.** Each needs a short investigation first.

| Site | Seen |
| --- | --- |
| IPA Archive (`stuffed18.github.io/ipa-archive-updated`) | 4 KB shell page; the data loads from somewhere else |
| AnyIPA (`anyipa.me`) | React app, behind Cloudflare; decrypted App Store apps |
| ARM Store (`armconverter.com/store`) | JavaScript app; decrypted App Store apps |
| iOSVizor (`iosvizor.com`) | server-rendered; downloads are on each app's page |
| Shiopa Mobile, Shimu (`help.shiopa.com/docs`) | documentation pages; the download links lead elsewhere |
| Eclipse (`eclipsemusic.app`) | no IPA link; may install through a Store link |
| Stremio Origin (`stremioorigin.com`) | no IPA link; a GitHub organisation exists |
| Vyla iGo (`vyla.cc/products/go`) | install instructions only |
| PairVPN Hotspot (`pairvpn.com/hotspot`) | no IPA link |

**Out of scope**, with the reason, so nobody tries again by accident:

| Site | Why |
| --- | --- |
| raincord, aDrama, Fireside, iosBoom, Legacy Store | `robots.txt` disallows everything |
| 4PDA | answers 403; files need a forum login |
| PlatinMods | needs an account |
| StrexoPlayer | TestFlight only; TestFlight never hands out an IPA |

Uriel and Ketsu turned out to be on GitHub; IPA-sources reads those itself.

## Design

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

## Risks

- Sites change without notice; fixture tests (saved copies of pages) show what changed.
- Shared hosts (MediaFire, Google Drive) may not allow range requests or may need a click-through page; an adapter that cannot reach a direct file link leaves that build out and reports it.

## Steps

| # | Step | Blocked by | Status |
| --- | --- | --- | --- |
| 01 | [The adapter frame, helpers and politeness](issues/01-adapter-frame.md) | nothing | needs-triage |
| 02 | [VyseTV and Fly Stream](issues/02-tier-1.md) | 01 | needs-triage |
| 03 | [iOSObscura through archive.org's API](issues/03-tier-2.md) | 01 | needs-triage |
| 04 | [One investigation per Tier 3 site](issues/04-tier-3-investigations.md) | 01 | needs-triage |
| 05 | [Offer the feeds to IPA-sources as Bridges](issues/05-register-in-ipa-sources.md) | 02 | needs-triage |

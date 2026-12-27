# Website features: app pages, search, tweaks, developers, quality, what's new

On hold (2026-12-27): the website stays as it is until the IPA re-read and the move to the Backend are done; then it is redesigned. See roadmap decision 23.

Status: needs-triage

Ideas agreed with the maintainer on 2026-12-27. The page layouts are not designed yet. Whether each page step starts with a prototype for the maintainer's OK is to be discussed with the redesign. Part of the [roadmap](../roadmap.md). Vocabulary: [GLOSSARY.md](../../GLOSSARY.md).

## Goal

Use what the [IPA re-read](../ipa-reread/spec.md) collects, and what we already have, to help people find apps and understand what they install:
- a page per app
- search, including by App Store link
- a tweak stats page with a page per tweak
- a page per original developer
- quality figures for each **Source**
- a "what's new" feed

## What is true today

- The site is one index page of **Sources** (moving to Astro in [website-framework](../website-framework/spec.md)).
- The facts store knows every build's real bundle ID, **Variant**, minimum iOS and library names. The re-read adds:
  - App Store details (official name, developer, genre, `itemId`)
  - icons
  - tweak files and feature lists
  - extension types
  - three build dates
- The data that took effort to collect is private ([private-state](../private-state/spec.md)). Pages show a curated view of it.

## Decisions (with reasons)

- **Static only.** Every page is generated at build time. Search runs in the browser over a JSON index. No backend until a feature truly needs one.
- **Show, don't dump.** A page and the search index carry only the fields they display. Never raw `_state` records, checksums, tweak-file strings or permission lists. The raw store stays private.
- **One site-data step** (01) turns the facts store, the pass stores and the Source Files into collections that every page reads:
  - **Apps** across **Sources**, keyed by real bundle ID
  - **Variants** and their versions
  - **tweaks** keyed by name, with their distinct builds by checksum
  - **developers** keyed by `artistId`
  - **Source** figures

  Pages never read `_state` directly.
- **App pages** (`/apps/<real bundle ID>/`): every **Source** and **Variant** carrying the app, versions, minimum iOS, tweaks and features. App Store name, developer, genre (the full genre, from [source-categories](../source-categories/spec.md)) and icon where known.
- **Search:**
  - by name or bundle ID (official or real)
  - by a pasted App Store link (`apps.apple.com/…/id878783582` → `itemId`), or the bare number

  Results link to app pages. `iTunesArtwork` is not used; icons come from the re-read's app icons.
- **Tweaks:**
  - a ranking counted by distinct tweak builds. A name with many checksums across apps is one maker's patch (for example `blatantspatch`), not one tweak.
  - categories: app tweak, unlocker, sideload fix, ad blocker, maker patch
  - names, categories and descriptions are automatic, from what the re-read collects. Nothing waits on the maintainer to fill a file (roadmap decision 21).
  - maker patches are found automatically: the same file name with different contents in many apps (decision 20).
  - `tweak-overrides.json` at the root (not `config.json`) has `ignore` and `include` maps. Each entry has a reason and is matched by file name or by `sha256:<hash>`. The file always wins over the automatic rule (decision 20).
  - a page per tweak: description or features, the apps and **Sources** that carry it, and its versions over time
- **Developer pages** (`/developers/<artistId>/`): the original developer's apps that we have mods of. Only from App Store data, never guessed from the **Entry**'s `developerName`, which is often the **Source**'s name.
- **Source quality figures** on the index page, as evidence next to the hand-set **Trust Levels**:
  - share of dead links (`unreadable`)
  - damaged builds
  - how often the JSON was corrected by the IPA
  - age of the newest build: the newest **Entry** date
- **"What's new" feed:** one site-wide static Atom file, `feed.xml`, of new **Variants** and versions, built from first-seen dates ([entry-archive](../entry-archive/spec.md) and the archived facts records from [private-state](../private-state/spec.md) step 07).
- **Dates.** The re-read's three dates (`packedAt`, `lastModified`, `versionDate`) feed "newer version in Source X" on app pages, and tweak trends. "Not updated since" ([contributing](../contributing/spec.md) step 06) does not use them: it uses the last day the feed could still be read, the newest across a **Source**'s feeds (roadmap decision 8).
- **Later:** a filter for GitHub **Sources** on the index page (the maintainer wants it; decision 23).

## Non-goals

- No accounts, comments or user input.
- No change to Source Files (categories are [source-categories](../source-categories/spec.md)).

## Risks

- **Worker file-count limit:** about 3,400 app pages, plus icons, tweak and developer pages, may pass 10k files. Step 08 checks it on every build.
- **Thin data before the re-read:** pages built earlier show what the facts store has today. The steps are built on fixtures and filled in after [ipa-reread](../ipa-reread/spec.md) step 17.
- **Scraping:** whatever a page shows can be collected. Accepted: the private store is what's protected.

## Steps

| # | Step | Blocked by | Status |
| --- | --- | --- | --- |
| 01 | [Site data collections](issues/01-site-data.md) | the website redesign (on hold) | needs-triage |
| 02 | [App pages](issues/02-app-pages.md) | 01, website-framework/02 | needs-triage |
| 03 | [Search](issues/03-search.md) | 02 | needs-triage |
| 04 | [Tweak stats and tweak pages](issues/04-tweaks.md) | 01, website-framework/02 | needs-triage |
| 05 | [Developer pages](issues/05-developers.md) | 02 | needs-triage |
| 06 | [Source quality figures](issues/06-source-quality.md) | 01, website-framework/02 | needs-triage |
| 07 | [What's new feed](issues/07-whats-new.md) | 01, entry-archive/02, private-state/07 | needs-triage |
| 08 | [File-count and size check](issues/08-size-check.md) | website-framework/04 | needs-triage |

**Parallel work:**
- Step 01 is a plain Node module tested with fixtures. It waits with the rest (decision 23).
- After 01 and website-framework/02: steps 02, 04 and 06 run side by side.
- After 02: steps 03 and 05 run side by side.

## Comments

> *This was generated by AI during triage.*

- Spec and every step → `needs-triage`, on hold until the IPA re-read and the move to the **Backend** are done; then the website is redesigned (roadmap decision 23). Not rewritten heavily: the redesign will change it.
- Settled decisions applied:
  - tweak names, categories and descriptions are automatic; maker patches are found automatically; `tweak-overrides.json` replaces the maintainer-written `tweaks.json` (decisions 20, 21)
  - one site-wide `feed.xml`
  - "age of the newest build" is the newest **Entry** date
  - "Not updated since" uses the last day the feed could be read, not the re-read dates (decision 8)
  - the prototype-for-the-maintainer's-OK gate is to be discussed with the redesign
  - later: a filter for GitHub **Sources** (decision 23)
- Open, from review:
  - step 01 needs the version 2 record and pass-store shapes from ipa-reread 04 and 12–16. Pin them in fixtures, or block 01 on those steps.
  - per-**Source** correction counts do not exist yet: the pipeline counts corrections for the whole run only (`src/pipeline.js` ~209, `src/site.js` ~92–94). Step 06 must add them.
  - step 08's limits are already in `docs/design.md` ~356 (20,000 files, 25 MiB per file).
  - only step 06 names a `docs/design.md` update; every step that changes the site needs one (decision 26).
  - where search lives (index page, its own page, or every page) is not stated.

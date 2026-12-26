# Website features: app pages, search, tweaks, developers, quality, what's new

Status: needs-triage

Ideas agreed with the maintainer on 2026-12-27. The page layouts are not designed yet: each page step starts with a quick prototype for the maintainer's OK. Part of the [roadmap](../roadmap.md). Vocabulary: [GLOSSARY.md](../../GLOSSARY.md).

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
  - `tweaks.json` on `main` (maintainer-written, like `sources.json`): category, display name and a one-line description for the top 30–50 tweaks, which cover about 75% of tweaked builds. Every other tweak shows its automatic feature list only.
  - a page per tweak: description or features, the apps and **Sources** that carry it, and its versions over time
- **Developer pages** (`/developers/<artistId>/`): the original developer's apps that we have mods of. Only from App Store data, never guessed from the **Entry**'s `developerName`, which is often the **Source**'s name.
- **Source quality figures** on the index page, as evidence next to the hand-set **Trust Levels**:
  - share of dead links (`unreadable`)
  - damaged builds
  - how often the JSON was corrected by the IPA
  - age of the newest build
- **"What's new" feed:** a static Atom file of new **Variants** and versions, built from first-seen dates ([entry-archive](../entry-archive/spec.md) and the archived facts records from [private-state](../private-state/spec.md) step 07).
- **Dates.** The re-read's three dates (`packedAt`, `lastModified`, `versionDate`) feed "Not updated since" ([contributing](../contributing/spec.md) step 06), "newer version in Source X" on app pages, and tweak trends.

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
| 01 | [Site data collections](issues/01-site-data.md) | nothing | ready-for-agent |
| 02 | [App pages](issues/02-app-pages.md) | 01, website-framework/02 | ready-for-agent |
| 03 | [Search](issues/03-search.md) | 02 | ready-for-agent |
| 04 | [Tweak stats and tweak pages](issues/04-tweaks.md) | 01, website-framework/02 | ready-for-agent |
| 05 | [Developer pages](issues/05-developers.md) | 02 | ready-for-agent |
| 06 | [Source quality figures](issues/06-source-quality.md) | 01, website-framework/02 | ready-for-agent |
| 07 | [What's new feed](issues/07-whats-new.md) | 01, entry-archive/02, private-state/07 | ready-for-agent |
| 08 | [File-count and size check](issues/08-size-check.md) | website-framework/04 | ready-for-agent |

**Parallel work:**
- Step 01 starts now; it is a plain Node module tested with fixtures.
- After 01 and website-framework/02: steps 02, 04 and 06 run side by side.
- After 02: steps 03 and 05 run side by side.

## Comments

# App Store lookup: each App's App Store details, collected daily

Status: ready-for-agent

Raised by the maintainer on 2026-12-28, after the re-read found an `iTunesMetadata.plist` in only 1 of 16,569 IPAs. Vocabulary: [GLOSSARY.md](../../GLOSSARY.md). Nothing in a **Source File** uses this data yet: it is collected now so it is there when a feature needs it ([source-categories](../source-categories/spec.md), [website-features](../website-features/spec.md)).

## Goal

The daily run asks Apple's public lookup API about the real bundle IDs we know, and keeps what it answers in the **Backend**: the app's App Store name, developer, genre, description, version and dates, or the fact that the App Store doesn't have it. A new bundle ID is looked up the day it first appears; after that each one is checked again about once a month, so Apple is asked as little as possible.

## Facts (checked 2026-12-28)

- `https://itunes.apple.com/lookup?bundleId=<id>,<id>,…&country=<cc>` returns JSON. No API key, Apple ID or account is needed.
- The API is Apple's own, official and public ([performance-partners.apple.com/search-api](https://performance-partners.apple.com/search-api)). Lookup by `bundleId` works but **is not in that page**: the page documents lookup by `id` (the App Store's `trackId`) and the `amg*` IDs only. So the `bundleId` parameter can stop working without notice, while `id` is covered by the docs.
- Each result carries its `trackId`. Once an app is found by bundle ID, later checks can use the documented `id=` lookup, which takes a comma-separated list too.
- One request with 200 bundle IDs answered `200 OK` with one result for each ID the store has; unknown IDs are simply missing. No maximum per request is documented.
- Apple's page: "approximately 20 calls per minute (subject to change)". It does not say what happens above that. Responses carry `Cache-Control: max-age=86400`: Apple allows reusing an answer for a day, and asking less often than that is always fine.
- About 3,400 real bundle IDs means about 17 requests per storefront for all of them, or 1 or 2 a day when a thirtieth of them is checked each day.
- Name, developer, genre and first release date rarely change. Version, current-version date, ratings and the description change with each App Store update, so with a monthly check they can be up to a month old. Each record keeps the date it was checked.
- Apple's terms on the page cover "Promo Content" (previews, album art, app icons): use it only to promote the item, next to a "Download on the App Store" badge. They say nothing about names, genres or dates.
- A result has, among others: `trackId`, `trackName`, `artistName`, `sellerName`, `primaryGenreId`, `primaryGenreName`, `genreIds`, `version`, `minimumOsVersion`, `releaseDate`, `currentVersionReleaseDate`, `price`, `averageUserRating`, `userRatingCount`, `contentAdvisoryRating`, `trackViewUrl`, `supportedDevices`, `description`, `releaseNotes`, `artworkUrl512`, `screenshotUrls`.
- Without `country` the lookup uses the US store. An app sold only in other countries is missing from it.
- **Measured on 2026-12-28** over our 3,391 real bundle IDs, at one request every 3.3 seconds (98 requests):
  - the US store had 2,324 (one batch of 200 answered `502` and was not retried, so the true US figure is somewhat higher)
  - of the rest, China had 91, Japan 68, Korea 5, and 12 more storefronts (gb, de, fr, br, ru, tw, hk, vn, tr, id, th, sa, in) 11 between them
  - 893 (26%) were in none: sideload-only apps, such as emulators, open-source apps and tweak tools
  - a full result averages 10.5 KB; its `description` averages 2,300 characters

## Rules this touches

[ADR-0004](../../docs/adr/0004-read-only-json.md) and AGENTS.md say this repository reads only the **Aggregate Repo** and AltStore-format feeds. They are about where **Entries** come from; this API brings no **Entries**, only details of apps we already have. It still needs a new ADR and one line in AGENTS.md, so nobody reads it as a broken rule.

## Decisions (maintainer, 2026-12-28)

- **How often.** A bundle ID with no record is looked up in the run that first sees it. A record is checked again once it is 30 days old, oldest first, at most a thirtieth of all records per run (at least 200), so after the first month the checks spread out by themselves. Apple's one-day cache time is a minimum, not a schedule.
- **Storefronts.** `us`, then for what it lacks `cn`, `jp` and `kr`, in that order, in the same run. The other storefronts found too few apps to be worth asking.
- **Which bundle IDs.** The real bundle IDs from the IPA facts only; never a derived **Variant ID** or the JSON's ID.
- **Found apps are checked by `id`.** Once a record has a `trackId`, its later checks use the documented `id=` lookup in its storefront. `bundleId=` is used only for bundle IDs never found, so most traffic depends only on the documented API.
- **What is kept**, per bundle ID: `trackId`, `trackName`, `artistName`, `artistId`, `sellerName`, `primaryGenreId`, `primaryGenreName`, `genreIds`, `version`, `minimumOsVersion`, `releaseDate`, `currentVersionReleaseDate`, `price`, `currency`, `averageUserRating`, `userRatingCount`, `contentAdvisoryRating`, `trackViewUrl`, `description`, `screenshotUrls` (iPhone only); plus the storefront it was found in, `checkedAt`, `firstFoundAt`, and `missingSince` for an app the store stops returning. Not kept: `releaseNotes`, artwork URLs, iPad screenshot URLs, and everything else.
- **Not found anywhere** is a record too (`missing`, with `checkedAt`), checked again monthly like the others: a sideload-only app can reach the App Store later.
- **Politeness.** One request at a time to `itunes.apple.com`, at least 3.5 seconds apart (under Apple's 20 a minute), up to 100 IDs each (200 bundle IDs were answered `502` on 2026-12-28). A failed request is retried once after 30 seconds; if it fails again, its records are left as they were and are due again next run.
- **Failures never fail the run.** A failed or reshaped answer is logged in the run report (requests made, found, missing, failed), and yesterday's records stay.
- **Published only through other steps.** The store lives in the **Backend**. Two steps use it in **Source Files**: [source-categories 01](../source-categories/issues/01-category-in-source-files.md) maps its genre to a `category`, and step 02 gives an app without screenshots Apple's iPhone screenshots.
- **Screenshots, knowingly** (maintainer, 2026-12-28): they show the App Store app, not the tweaked build, and Apple's terms on the page cover app icons as "Promo Content" without naming screenshots. iPhone only, because AltStore and SideStore reject a whole **Source File** for an iPad screenshot without a size.

## Tickets

| # | Ticket | Blocked by | Status |
| --- | --- | --- | --- |
| 01 | The App Store lookup step ([ADR-0006](../../docs/adr/0006-app-store-lookup.md)) | nothing | done |
| 02 | [App Store screenshots in Source Files](issues/02-screenshots.md) | 01 | ready-for-agent |

## Not in scope

- Showing anything else from it (name, developer, description, ratings) in a **Source File** or on the website. That is a later decision per feature.
- Downloading icons or screenshots from Apple.

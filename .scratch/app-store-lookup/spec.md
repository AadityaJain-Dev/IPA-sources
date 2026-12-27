# App Store lookup: each App's App Store details, collected daily

Status: needs-triage

Raised by the maintainer on 2026-12-28, after the re-read found an `iTunesMetadata.plist` in only 1 of 16,569 IPAs. Vocabulary: [GLOSSARY.md](../../GLOSSARY.md). Nothing in a **Source File** uses this data yet: it is collected now so it is there when a feature needs it ([source-categories](../source-categories/spec.md), [website-features](../website-features/spec.md)).

## Goal

Each daily run asks Apple's public lookup API about every real bundle ID we know, and keeps what it answers in the **Backend**: the app's App Store name, developer, genre, current version and dates, or the fact that the App Store doesn't have it.

## Facts (checked 2026-12-28)

- `https://itunes.apple.com/lookup?bundleId=<id>,<id>,…&country=<cc>` returns JSON. No API key, Apple ID or account is needed.
- Lookup by `bundleId` works but **is not documented**: Apple's page ([performance-partners.apple.com/search-api](https://performance-partners.apple.com/search-api)) documents `id` and `amg*` lookups only. It can stop working without notice.
- One request with 200 bundle IDs answered `200 OK` with one result for each ID the store has; unknown IDs are simply missing. No maximum per request is documented.
- Apple's page: "approximately 20 calls per minute (subject to change)". It does not say what happens above that. Responses carry `Cache-Control: max-age=86400`, so once a day is what Apple expects.
- About 3,400 real bundle IDs means about 17 requests per storefront, well under a minute at the documented rate.
- Apple's terms on the page cover "Promo Content" (previews, album art, app icons): use it only to promote the item, next to a "Download on the App Store" badge. They say nothing about names, genres or dates.
- A result has, among others: `trackId`, `trackName`, `artistName`, `sellerName`, `primaryGenreId`, `primaryGenreName`, `genreIds`, `version`, `minimumOsVersion`, `releaseDate`, `currentVersionReleaseDate`, `price`, `averageUserRating`, `userRatingCount`, `contentAdvisoryRating`, `trackViewUrl`, `supportedDevices`, `description`, `releaseNotes`, `artworkUrl512`, `screenshotUrls`.
- Without `country` the lookup uses the US store. An app sold only in other countries is missing from it.

## Rules this touches

[ADR-0004](../../docs/adr/0004-read-only-json.md) and AGENTS.md say this repository reads only the **Aggregate Repo** and AltStore-format feeds. They are about where **Entries** come from; this API brings no **Entries**, only details of apps we already have. It still needs a new ADR and one line in AGENTS.md, so nobody reads it as a broken rule.

## Open questions (for triage)

1. **Storefronts.** US every day; the bundle IDs the US store doesn't have are retried in a few other storefronts once a week?
2. **What is kept.** An allowlist of the facts above, without `description`, `releaseNotes`, artwork or screenshot URLs?
3. **History.** One current record per bundle ID, plus the date it was first found and the date it stopped being found (an app pulled from the App Store)?
4. **Which bundle IDs.** The real bundle IDs from the IPA facts only, never derived **Variant IDs** or the JSON's IDs?
5. **When the API fails** or changes shape: log it in the run report, keep yesterday's records, and never fail the run?
6. **Genres.** Once this data exists, re-triage [source-categories 01](../source-categories/issues/01-category-in-source-files.md) with it as the genre source?

## Not in scope

- Showing any of it in a **Source File** or on the website. That is a later decision per feature.
- Downloading icons or screenshots from Apple.

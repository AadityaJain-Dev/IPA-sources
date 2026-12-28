# Ask Apple's public lookup API about apps we already list

We wanted each App's App Store name, developer, genre and dates for later features (a `category` in Source Files, screenshots), and the IPAs almost never hold them: an `iTunesMetadata.plist` was in 1 of 16,569. [ADR-0004](0004-read-only-json.md) says this repository reads only the **Aggregate Repo** and AltStore-format feeds. Decided 2026-12-28 ([spec](../../.scratch/app-store-lookup/spec.md)).

The daily build also asks `https://itunes.apple.com/lookup` about the real bundle IDs in the IPA facts, and keeps an allowlist of what it answers in the **Backend** (`app-store.jsonl`).

This is not an exception to what ADR-0004 decides:

- **It brings no Entries.** ADR-0004 is about where **Entries** come from. The API only says more about apps already listed, and can add, move or remove none.
- **It is Apple's own public JSON API**, with no account or key, not scraping a website.

Apple's terms and limits shape how we use it: one request at a time, 3.5 seconds apart (Apple names about 20 a minute), up to 200 IDs in each, and a bundle ID is checked again only after 30 days. Lookup by `bundleId` works but is not in Apple's documentation, so an app found once is checked by its documented `id`.

## Considered Options

- **Read only what the IPAs hold**: rejected, for the figure above.
- **Scrape App Store pages**: rejected, as this repository scrapes nothing.
- **Ask the lookup API**: chosen.

## Consequences

- The data is up to about a month old, and apps the App Store never had (about a quarter of ours) have none.
- `bundleId` lookup can stop working without notice. New apps would then stay unfound; apps found before are unaffected.
- A failed or changed answer is reported and never fails the run.

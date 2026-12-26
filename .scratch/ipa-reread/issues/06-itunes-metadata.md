# 06: Safe keys from iTunesMetadata.plist

Status: ready-for-agent
Blocked by: 04

Spec: [../spec.md](../spec.md), *Small extra reads per IPA*

Test-first.

- When `hasITunesMetadata`, read it (size-capped, stored or deflate) and parse it with `src/plist.js`.
- Keep `appStore` from an **allowlist** only: `itemId`, `softwareVersionBundleId`, `itemName`, `artistName`, `artistId`, `genre`, `genreId`, `subgenres` (a list of `{ genreId, genre }` in the plist's order, as [source-categories](../../source-categories/spec.md) expects), `releaseDate`. Everything else is dropped before the record is built: no Apple ID, name, purchase or download info.
- The raw bytes are never written to disk, the report or a log, and neither is any key outside the allowlist. An error message must not quote the file's content.
- A broken file gives `appStore: null` and leaves the rest of the record intact.

**Acceptance**

- A test plist with `appleId`, `userName`, `purchaseDate` and `com.apple.iTunesStore.downloadInfo` produces a record with none of them.
- Tests for a missing, broken or oversized file.

## Comments

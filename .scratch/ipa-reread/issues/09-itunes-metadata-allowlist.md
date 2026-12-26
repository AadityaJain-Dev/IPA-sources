# 09: Safe keys from iTunesMetadata.plist

Status: ready-for-agent
Blocked by: nothing

Spec: [../spec.md](../spec.md), *Small extra reads per IPA*

A pure module, `src/itunes-metadata.js`, test-first. Step 11 wires it in.

- `appStoreFacts(plist)`: takes an **allowlist** only:
  - `itemId`
  - `softwareVersionBundleId`
  - `itemName`
  - `artistName`, `artistId`
  - `genre`, `genreId`
  - `subgenres` (a list of `{ genreId, genre }` in the plist's order, as [source-categories](../../source-categories/spec.md) expects)
  - `releaseDate`

  Types are checked; a wrong type becomes `null`.
- Everything else is dropped before anything is returned: no Apple ID, name, purchase or download info. An error message never quotes the plist's content.

**Acceptance**

- A test plist with `appleId`, `userName`, `purchaseDate` and `com.apple.iTunesStore.downloadInfo` yields none of them.
- Tests cover a wrong type, missing keys and an empty dictionary.

## Comments

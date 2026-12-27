# 09: Safe keys from iTunesMetadata.plist

Status: ready-for-agent
Blocked by: nothing

Spec: [../spec.md](../spec.md), *Small extra reads per IPA*

A pure module, `src/itunes-metadata.js`, test-first. Step 11 wires it in.

- `appStoreFacts(plist)`: takes an **allowlist** only, with these types:
  - `itemId`: number (a whole number)
  - `softwareVersionBundleId`: string
  - `itemName`: string
  - `artistName`: string; `artistId`: number
  - `genre`: string; `genreId`: number
  - `subgenres`: a list of `{ genreId: number, genre: string }` in the plist's order, as [source-categories](../../source-categories/spec.md) expects
  - `releaseDate`: string, as the plist gives it

  Apple's original genre and subgenres are kept exactly; no mapping to Store categories here (roadmap decision 22). A number written as a string of digits becomes a number. Any other wrong type becomes `null`; a bad subgenre item is dropped. Every key is always present in the output, `null` when missing.
- Everything else is dropped before anything is returned: no Apple ID, name, purchase or download info. An error message never quotes the plist's content.

**Acceptance**

- A test plist with `appleId`, `userName`, `purchaseDate` and `com.apple.iTunesStore.downloadInfo` yields none of them.
- Tests cover each field's type, a numeric string, a wrong type, a bad subgenre item, missing keys and an empty dictionary.
- `docs/design.md` *Code and tests* lists the module.

## Comments

- Added beside `appStoreFacts`: `parseAppStore(bytes)` and `MAX_PLIST_BYTES` (128 KiB). Step 11 should use both (the cap for `readZipEntry`, then `parseAppStore`) instead of calling `parsePlist`: the plist reader's error messages quote the file, so catching and reporting them would break "An error message never quotes the plist's content". `parseAppStore` returns `null` and never throws.

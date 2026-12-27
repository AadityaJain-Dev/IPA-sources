# 04: Version 2 facts from the file list and Info.plist

Status: ready-for-agent
Blocked by: 03

Spec: [../spec.md](../spec.md), *New facts kept*, first group

Test-first, in `src/zip.js`, `src/ipa-contents.js` and `src/ipa-reader.js`. No new request.

- `src/zip.js`: `parseCentralDirectory` also returns each entry's `crc32` and its DOS date and time. Today it drops both.
- From the file list:
  - `frameworks` (names)
  - `bundles` (names)
  - `tweakFiles` (path, CRC32, uncompressed size) for every non-`libswift` `.dylib` anywhere in the app, plus the `Root.plist` and English `.strings` (`en.lproj` or `Base.lproj`) of each **tweak's own bundle**: a `*.bundle` that holds a `Root.plist`, or whose name matches a tweak `.dylib` (`YTLite.dylib` ↔ `YTLite.bundle`). Never Apple's `Settings.bundle`, never framework or resource bundles. This keeps the store near 43 MB instead of 109 MB (step 02's numbers; decision 27).
  - `hasITunesMetadata`
  - `packedAt`: the newest DOS date and time in the central directory, written as a local time with no zone; `null` when every date is zero or 1980-01-01
- From the `HEAD` response the reader already gets: `lastModified` (the `Last-Modified` header as ISO 8601, or `null`)
- `libraries` stays exactly as today, so the **Fingerprint** does not change.
- From `Info.plist`: `displayName`, `executable`, `iconFiles`, `requiredCapabilities`, `permissions` (key names only).
- Records get `factsVersion: FACTS_VERSION` (still 1 after this step; see step 03).
- Reading single files from the zip is step 19, not this one.
- `docs/design.md` *IPA inspection* updated. **Tweak File** added to `GLOSSARY.md`.
- Touches `src/zip.js` and `src/ipa-reader.js`, as does step 19: whichever lands second merges.

**Acceptance**

- Tests from file lists and plists cover: CRC32 and DOS times parsed (including ZIP64 entries), tweak dylibs in subfolders, a tweak's own bundle with `.strings` and no `Root.plist` kept, `Settings.bundle` and a resource bundle left out, framework and bundle names, an app with none, `iTunesMetadata.plist` present and absent, zero dates giving `packedAt: null`, odd plist value types.
- An existing Fingerprint test proves grouping is unchanged.

## Comments

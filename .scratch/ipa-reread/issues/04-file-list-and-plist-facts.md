# 04: Version 2 facts from the file list and Info.plist

Status: ready-for-agent
Blocked by: 03

Spec: [../spec.md](../spec.md), *New facts kept*, first group

Test-first, in `src/ipa-contents.js` and `src/ipa-reader.js`. No new request.

- From the file list:
  - `frameworks` (names)
  - `bundles` (names)
  - `tweakFiles` (path, CRC32, uncompressed size for every non-`libswift` `.dylib` anywhere in the app, and every `.plist` inside a `*.bundle`)
  - `hasITunesMetadata`
  - `packedAt`: the newest DOS date and time in the central directory, written as a local time with no zone; `null` when every date is zero or 1980-01-01
- From the `HEAD` response the reader already gets: `lastModified` (the `Last-Modified` header as ISO 8601, or `null`)
- `libraries` stays exactly as today, so the **Fingerprint** does not change.
- Add one reader helper, `readZipEntry(name, { maxCompressed, maxBytes, partial })`, that fetches and inflates one file from the zip (with `partial` for a truncated deflate stream). Steps 10, 11, 13–16 use it instead of each writing their own range logic.
- From `Info.plist`: `displayName`, `executable`, `iconFiles`, `requiredCapabilities`, `permissions` (key names only).
- Records get `factsVersion: 2`.
- `docs/design.md` *IPA inspection* updated. **Tweak File** added to `GLOSSARY.md`.

**Acceptance**

- Tests from file lists and plists cover: tweak dylibs in subfolders, framework and bundle names, an app with none, `iTunesMetadata.plist` present and absent, odd plist value types.
- An existing Fingerprint test proves grouping is unchanged.

## Comments

# 19: Read one file from the zip

Status: ready-for-agent
Blocked by: nothing

Spec: [../spec.md](../spec.md), *Small extra reads per IPA*

Test-first, in `src/zip.js` and `src/ipa-reader.js`. Split out of step 04. Steps 10, 11 and 13–16 use it instead of each writing their own range logic.

- `src/zip.js`: a pure `inflateEntry(entry, bytes, { maxBytes, partial })`. A stored entry is returned as is (capped). A deflated one is raw-inflated. With `partial`, a truncated deflate stream is inflated with `Z_SYNC_FLUSH` and returns the bytes it could get, instead of failing.
- `src/ipa-reader.js`: `readZipEntry(name, { maxCompressed, maxBytes, partial })`. It finds the entry in the central directory, range-reads its local header (whose extra field can differ from the central one) and up to `maxCompressed` bytes of data, then calls `inflateEntry`. It uses the reader's fetch, User-Agent, per-host queue and backoff.
- Every size and offset is checked and capped. Bad input gives a clear error, never a crash, and never quotes file contents.
- `docs/design.md` *IPA inspection* (single-file reads) and *Code and tests* updated.
- Touches `src/zip.js` and `src/ipa-reader.js`, as does step 04: whichever lands second merges.

**Acceptance**

- Tests cover: a stored entry, a deflated entry, a truncated deflate stream with `partial` (bytes returned) and without (error), output over `maxBytes`, a local header with a longer extra field than the central one, a missing entry, and a fake fetch asked for exactly one range.

## Comments

- Built as `ipa.readZipEntry(name, options)` on the object `readIpa.open(url)` returns. Two departures: it asks for a second range when the local header's extra field is over 1 KB (one is not enough then), and the local header name check now also matches latin1, so Info.plist is found in macOS zips with non-ASCII names (UTF-8 names without the UTF-8 flag) instead of the build being marked damaged.

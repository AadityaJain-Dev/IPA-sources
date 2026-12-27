# 11: Read iTunesMetadata.plist in the reader

Status: ready-for-agent
Blocked by: 04, 09, 19

Spec: [../spec.md](../spec.md), *Small extra reads per IPA*

Wire `src/itunes-metadata.js` into the reader, test-first.

- On every IPA: when `hasITunesMetadata`, read it with `readZipEntry` (step 19, small cap) and parse it with `parseAppStore(bytes)` from `src/itunes-metadata.js` (step 09), which never throws and never quotes the file: the plist holds the downloader's Apple ID. Expect it to be rare (step 02 found none in 50 IPAs); keep reading it anyway (decision 30). Every record written from now on carries `appStore`: the object from `appStoreFacts`, or `null` when the file is missing, broken or over the cap (roadmap decision 18). The raw bytes are never written to disk, a report or a log.
- If step 10 has already landed, set `FACTS_VERSION` to 2 in this change and update the test that pins it (roadmap decision 17).
- `docs/design.md` *IPA inspection* updated, including that a version 1 record, `appStore: null` and `genreId: null` all mean "no genre".
- Touches `src/ipa-reader.js` with one call (see step 10).

**Acceptance**

- Reader tests with a fake fetch: present, absent (`appStore: null`), broken (`null`), oversized (`null`). A record never carries a key outside the allowlist.

## Comments

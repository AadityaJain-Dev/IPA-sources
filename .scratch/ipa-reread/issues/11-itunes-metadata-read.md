# 11: Read iTunesMetadata.plist in the reader

Status: ready-for-agent
Blocked by: 04, 09

Spec: [../spec.md](../spec.md), *Small extra reads per IPA*

Wire `src/itunes-metadata.js` into the reader, test-first.

- When `hasITunesMetadata`, read it with `readZipEntry` (small cap) and parse it. Keep `appStore` from `appStoreFacts`, or `null` when broken. The raw bytes are never written to disk, a report or a log.
- Touches `src/ipa-reader.js` with one call (see step 10).

**Acceptance**

- Reader tests with a fake fetch: present, absent, broken, oversized. A record never carries a key outside the allowlist.

## Comments

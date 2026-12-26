# 10: Read the start of the main program

Status: ready-for-agent
Blocked by: 02, 04, 05

Spec: [../spec.md](../spec.md), *Small extra reads per IPA*

Wire `src/macho.js` into the reader, test-first.

- Find `Payload/*.app/<executable>` and read its start with `readZipEntry(…, { partial: true })` up to a compressed cap set from step 02's numbers. If the arm64 slice of a fat binary starts beyond the cap, store `main: { unread }`.
- Keep `main: { loads, encrypted, minOS }`. An unreadable program is never a failed record. Host trouble behaves as for any other request.
- Touches `src/ipa-reader.js` with one call. Step 11 adds another; whichever lands second merges trivially.

**Acceptance**

- Reader tests with a fake fetch cover: a stored and a deflated program, a fat binary beyond the cap, a missing executable.

## Comments

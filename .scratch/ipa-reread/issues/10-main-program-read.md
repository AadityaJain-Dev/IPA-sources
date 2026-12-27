# 10: Read the start of the main program

Status: ready-for-agent
Blocked by: 02, 04, 05, 19

Spec: [../spec.md](../spec.md), *Small extra reads per IPA*

Wire `src/macho.js` into the reader, test-first.

- Find `Payload/*.app/<executable>` and read its start with `readZipEntry(…, { partial: true })` (step 19) up to a compressed cap of **32 KB** (decision 31: step 02 found at most 4.2 kB needed by any non-fat program; 32 KB instead of 256 KB saves about 3.5 GB). Make it a named constant. If the arm64 slice of a fat binary starts beyond the cap, store `main: { unread }`.
- Keep `main: { loads, encrypted, minOS }`. An unreadable program is never a failed record. Host trouble behaves as for any other request.
- If step 11 has already landed, set `FACTS_VERSION` to 2 in this change and update the test that pins it (roadmap decision 17).
- `docs/design.md` *IPA inspection* updated (the extra request and what is kept).
- Touches `src/ipa-reader.js` with one call. Step 11 adds another; whichever lands second merges trivially.

**Acceptance**

- Reader tests with a fake fetch cover: a stored and a deflated program, a fat binary beyond the cap, a missing executable, and the record's `main` with version 2 injected.

## Comments

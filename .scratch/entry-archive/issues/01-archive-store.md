# 01: The archive file and its merge rules

Status: ready-for-agent
Blocked by: nothing

Spec: [../spec.md](../spec.md), *Design*

Test-first. A module, `src/entry-archive.js`, built like `src/facts-store.js`.

- `openArchive(path)` returns:
  - `lines`: a Map by **Facts key**
  - `add(entry, { input, position, date, sourceSlug? })`: appends one line
  - `compact()`: rewrites the file sorted by **Facts key**, through a temporary file
- Every key is `factsKey(downloadURL)` from `src/facts-store.js`, so one IPA under two fastsign tokens is one line.
- `add` on a known key replaces `entry` (with the newest URL) and `lastSeen`, and adds the input to `from`. A later date resets `from` to that input. It keeps `firstSeen` and the first `sourceSlug`.
- A damaged last line is ignored, and the next line starts on a fresh line.
- `mergeArchives(a, b)`: the union. Per key, the newer `lastSeen` wins; `firstSeen` is the earlier one; `sourceSlug` comes from the earlier line.
- No pipeline change yet.
- `docs/design.md` *Code and tests*: list the module. Its file is documented in *Outputs* by step 02, when something writes it.

**Acceptance**

- Tests cover:
  - a new URL
  - the same URL again (one line, `lastSeen` moved)
  - the same file under two fastsign tokens (one line, newest URL)
  - a replaced file at the same URL
  - two inputs on one day (both in `from`, with their positions)
  - `sourceSlug` kept from the first line
  - the file sorted by key after `compact()`
  - a damaged last line
  - merging two archives

## Comments

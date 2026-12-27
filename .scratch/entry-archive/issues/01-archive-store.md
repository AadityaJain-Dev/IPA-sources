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

### Built (2026-12-27)

`src/entry-archive.js`, its `STATE_FILES` row and the `entries` merge rule. Nothing writes or publishes from the archive yet.

**Departure from the spec: a folder of 16 files, `entry-archive/`, not `entries.jsonl`.** Read steps 02 and 03 that way.

- Size at the start: 16,149 distinct download URLs (the seed's count), about 1.3 kB of raw **Entry** each plus the line's key, dates and `from`: about 24 MB. A trial with 16,149 generated **Entries** wrote 20.9 MB.
- Growth: 9,369 of the **Entries** are dated 2026, about 26 a day, so about 14 MB a year. One file would pass GitHub's 50 MiB warning in about two years and its 100 MiB block in about five, sooner once feeds add older builds. It only ever grows.
- In the trial the largest of the 16 files was 1.4 MB.
- The split is the facts store's (SHA-1 of the **Facts key**), not the spec's "first character of the URL's host": most URLs are on `github.com`, so one host file would hold most of the archive.
- The name is `entry-archive/` so that it can't be read as the facts archive, `ipa-facts-archive/`.

**Seed setting: download and upload.** The seed will inspect archived **Entries** (step 03), so the archive travels like the facts store. The merge is a union per key, so a stale local copy can't lose or roll back a line. `seed-upload.js` loops over `STATE_FILES`, so it already moves the folder; step 03 still has to make `runSeed` read it and update the README.

**For step 02**

- In `runBuild`, `archive` already names the facts archive; call this one `entryArchive`.
- A few **Entries** share a download URL (6 of 16,155 at the seed), so they make one line, and a second `add` in the same run replaces the first's `entry` and position. To keep `repo.json`'s output byte-identical for them, add only the first **Entry** of each **Facts key** per run.
- `add` returns `false` for an **Entry** without a download URL; it is not archived.
- `add` writes one line per call. In the trial on Windows, 16,149 calls took 16 to 35 s (other work was running).
- History: every line changes daily (`lastSeen`, and positions shift when new **Entries** arrive). In the trial the **Backend**'s packed history grew about 0.24 MB a day, about 90 MB a year, against GitHub's advice to stay under 1 GB.

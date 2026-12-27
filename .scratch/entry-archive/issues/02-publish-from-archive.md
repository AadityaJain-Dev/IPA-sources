# 02: Build, inspect and prune from the archive

Status: ready-for-agent
Blocked by: 01

Spec: [../spec.md](../spec.md), *What is published*, *Order handed to Classify*, *Inspection, pruning and the seed*

Test-first. Start with a snapshot test of the fixture build's `site/sources/*.json` and `site/index.json`, taken on the code before the change.

- Each `runBuild` adds today's `repo.json` **Entries** to `_state/entries.jsonl`, with `from: { aggregate: <position> }`. It then builds from every archived **Entry** that is not `unreadable` and not from an excluded origin.
- **Entries** are handed to cleaning and *Classify* in the spec's order: today's inputs by position, then archive-only **Entries** by **Facts key**.
- Inspection, `markAndPrune`, `factTotals` and `countCorrections` take every archived **Entry** not from an excluded origin, `unreadable` ones included, instead of `ipaURLs(aggregate.apps)` (roadmap decision 15).
- The sanity check stays on `repo.json`, and `index.json`'s **Aggregate Repo** count stays `repo.json`'s.
- Add the run-report line: **Entries** published only from the archive, per **Source**.
- `docs/design.md`:
  - *Pipeline*: the archive step, and what is published
  - *Outputs*: `_state/entries.jsonl` and its line format
  - *Failure handling*: pruning over the archive
  - *Run report*: the new line
- Touches `src/pipeline.js` and `src/site.js` (report). The roadmap's shared-files table lists other steps on `src/pipeline.js`.

**Acceptance**

- The snapshot test passes unchanged: with an empty archive, the fixture build writes byte-identical Source Files and `index.json`.
- An **Entry** missing from the next `repo.json` is still published, and counted in the report line. Once its facts say `unreadable`, it is not published.
- Its `unreadable` record is not pruned after `pruneAfterDays` while its line is archived.
- A never-read IPA of an archive-only **Entry** is inspected within the budget.
- The same IPA under a new fastsign token the next day stays one archived line, and is not read again.

## Comments

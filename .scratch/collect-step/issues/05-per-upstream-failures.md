# 05: Per-input failures and upstreams.json

Status: ready-for-agent
Blocked by: 04, private-state/03

Spec: [../spec.md](../spec.md), *Failures, per input*

Test-first, with fake **Collectors**.

- This step owns `_state/upstreams.json`: `{ "<input>": { "lastGoodRead": "YYYY-MM-DD", "count": <Entries>, "http": {} } }`, keyed by `aggregate` and `feed:<slug>`, sorted by key.
  - `http` is passed to the **Collector** as `ctx.state.http` and saved from its result. It stays `{}` until feed-collector/02.
  - A result with `notModified: true` is a good read (roadmap decision 8). It keeps the previous `count`.
- A feed that throws, returns an error, or returns fewer than `minEntryRatio` of its previous `count` is failed for this run:
  - its **Entries** are not refreshed and stay published from the archive
  - its record keeps the old `lastGoodRead` and `count`
  - the run goes on
- The **Aggregate Repo**'s failure still stops publishing, as today.
- The run report lists every failed input with its error and last good read. A private feed is named by its slug only, never its URL.
- Add `upstreams.json` to private-state/03's list of state files. Merge rule: per input, the newer `lastGoodRead` wins.
- `docs/design.md`:
  - *Pipeline*: the sanity check per input
  - *Outputs*: `_state/upstreams.json`
  - *Run report*: failed inputs
- Touches `src/collect.js`, `src/pipeline.js`, `src/site.js` (report) and private-state/03's state-file list.

**Acceptance**

- These fake feeds each leave the run green, with their **Entries** still published, a report line, and an unchanged `lastGoodRead`:
  - one that throws
  - one that returns a tenth of its previous count
- A fake feed that answers `notModified` moves `lastGoodRead` and keeps `count`.
- A failing private feed's report line holds its slug and not its URL.
- A merge test: two `upstreams.json` copies give the newer `lastGoodRead` per input.

## Comments

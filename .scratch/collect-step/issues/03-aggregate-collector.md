# 03: The Aggregate Repo as the first Collector

Status: ready-for-agent
Blocked by: entry-archive/02

Spec: [../spec.md](../spec.md), *Collectors* and *Collect*

Test-first. Start with a snapshot test of the fixture build's `site/sources/*.json` and `site/index.json`, taken on the code before the change.

- A module, `src/collect.js`: `collect(collectors, ctx)` runs each **Collector** and returns its results with the merged **Entries**. With one **Collector** the merge passes its **Entries** through in order.
- The **Aggregate Repo** **Collector** (in `src/aggregate.js`):
  - wraps `loadAggregate`, returning `{ input: 'aggregate', entries, text }`
  - keeps `--aggregate` and `--save-aggregate`
  - keeps the sanity check and its stop, as today
- `runBuild` runs *Collect*, then hands the **Entries** to the archive step from entry-archive/02 and on to *Classify*.
- `runSeed` runs *Collect* too, instead of `loadAggregate`, so the seed reads every input (roadmap decision 15).
- `ctx` holds `config`, `fetch`, `hostState`, `clock`, `log`, `aggregateFile` and the archive (read only), as the spec's *Collectors* says.
- `hostState` is loaded before *Collect* and saved after inspection (it moves out of `inspectWithHostState`), so a later **Collector** can share it.
- No config change. There is no `collectors` setting.
- `docs/design.md`: *Pipeline* steps 1–2 become *Collect*, with the **Aggregate Repo** as its one **Collector**. *Local seed run* says the seed runs *Collect*.
- Touches `src/pipeline.js`, `src/aggregate.js` and the new `src/collect.js`.

**Acceptance**

- The snapshot test passes unchanged after the change: the fixture build writes byte-identical Source Files and `index.json`.
- A `runSeed` test with a fake **Collector** inspects the IPAs of that **Collector**'s **Entries**.
- A broken `repo.json` still stops `runBuild` and `runSeed` before anything is written.
- `npm test` passes.

## Comments

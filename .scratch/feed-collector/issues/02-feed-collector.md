# 02: The Feed Collector

Status: ready-for-agent
Blocked by: 01, collect-step/05, collect-step/06

Spec: [../spec.md](../spec.md), *Reading a feed*

Test-first against the fake host in `test/helpers/fake-host.js`.

- A module, `src/feed-collector.js`, the second **Collector**.
  - It reads every public feed from `loadFeeds` (collect-step/02), in slug order.
  - It uses a polite fetcher built from `ctx` (`createPoliteFetch`, collect-step/06), with the spec's limits.
  - It parses with `parseFeed` (step 01).
- Conditional requests from `ctx.state.http`. The new `etag` / `lastModified` go back in the result's `http`.
- A `304` returns `notModified: true`. Its **Entries** are the lines of `ctx.archive` whose `from` names `feed:<slug>`, at their saved positions.
- A feed that is oversize, not HTTPS, unparseable, empty, or a repeat of an earlier `identifier` returns `{ error }`.
- Private feeds are skipped here. Step 04 reads them.
- `runBuild` and `runSeed` run it after the **Aggregate Repo** **Collector**. With `feeds.json` at `{}` it does nothing, and the output is unchanged.
- `docs/design.md`:
  - *Pipeline*: *Collect* reads feeds
  - *Budget and politeness*: feed requests
  - *Outputs*: `http` in `_state/upstreams.json`
  - *Run report*: skipped versions per feed
- Touches the new `src/feed-collector.js`, `src/collect.js` and `src/pipeline.js`.

**Acceptance**

- A `200` feed gives its **Entries**, which land in the Source Files.
- The next run sends `If-None-Match`. A `304` costs no parse and keeps those **Entries** published, with `lastGoodRead` moved.
- These feeds each fail with a report line, and the run stays green:
  - an oversize feed
  - an `http://` feed
  - an unparseable feed
  - a second feed with the same `identifier`
- With `feeds.json` at `{}`, the fixture build is byte-identical to before.

## Comments

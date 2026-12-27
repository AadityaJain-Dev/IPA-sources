# 01: The input setting

Status: ready-for-agent
Blocked by: feed-collector/02

Spec: [../spec.md](../spec.md), *Input mode*

Test-first, with a fake **Aggregate Repo** **Collector** and a fake feed.

- Add `input` to `config.json` (`"aggregate"`) and to `validateConfig` (`src/config.js`): default `aggregate`; `aggregate`, `both` or `own`; anything else refused with a message.
- `both` behaves like `aggregate` until step 02 adds the coverage table.
- In `own`:
  - the **Aggregate Repo**'s failure (download, JSON or `minEntryRatio`) is a failed input with a report line, and publishing goes on from the archive and the feeds
  - its **Entries** of **Sources** that have a direct feed this run are dropped from this run's inputs
- `docs/design.md`:
  - *Pipeline*: the sanity-check step per mode
  - *Config*: `input`
- Touches `src/config.js`, `config.json`, `src/collect.js` and `src/pipeline.js`.

**Acceptance**

- Config tests: a missing `input` gives `aggregate`; `"own"` passes; `"x"` is refused.
- With a failing fake **Aggregate Repo**, `aggregate` stops before writing. `own` publishes from the archive and the feed, with a report line.
- In `own`, an **Aggregate Repo** **Entry** of a **Source** with a direct feed is not among the run's inputs. One of a **Source** without a direct feed is.

## Comments

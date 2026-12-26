# 12: The distinct-key pass runner

Status: ready-for-agent
Blocked by: 03

Spec: [../spec.md](../spec.md), *Separate passes*

Test-first. A generic module, `src/passes.js`, that steps 13–16 plug into, so none of them rebuilds stores, budgets or politeness.

- A **pass** declares:
  - its store file (sorted JSONL or JSON; append, then compact, like the facts store)
  - how to list its keys from the facts store (with the IPA URL and zip entry to read for each)
  - `read(key, helpers)`
  - its budget name in `config.json`
- The runner selects keys with no record (and due retries, as in `failureRecord`). It reads them through the inspector's per-host queues, backoff and graceful stop. It runs after the IPA reads in `build` and `seed`.
- `seed:upload` and `seed:download` move every pass store with the facts store. Wherever `_state` lives then, see [private-state](../../private-state/spec.md).
- Touches `src/cli.js` and `src/pipeline.js`. See the roadmap's shared-files table.

**Acceptance**

- Tests with a fake pass cover: key selection, budget, retry spacing, resume, a host in backoff, and that the store is compacted.

## Comments

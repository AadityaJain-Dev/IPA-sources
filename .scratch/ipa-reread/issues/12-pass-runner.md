# 12: The distinct-key pass runner

Status: ready-for-agent
Blocked by: 03, private-state/05

Spec: [../spec.md](../spec.md), *Separate passes*

Test-first. A generic module, `src/passes.js`, that steps 13–16 plug into, so none of them rebuilds stores, budgets or politeness. It waits for [private-state/05](../../private-state/issues/05-seed-commands.md), so the seed commands already move every file in the state-file list and this step only adds rows to it.

- A **pass** declares:
  - its store file (sorted JSONL or JSON; append, then compact, like the facts store)
  - how to list its keys from the facts store (with the IPA URL and zip entry to read for each)
  - `read(key, helpers)`
  - its budget name
- Every pass record carries `checkedAt` (ISO time of the read). It is the timestamp the state-file list's `newer` rule compares.
- The runner selects keys with no record (and due retries, as in `failureRecord`). It reads them through the inspector's per-host queues, backoff and graceful stop. It runs after the IPA reads in `build` and `seed`.
- Budgets: `build` reads at most `passes.<name>.maxPerRun` keys per pass per run; `seed` has no budget, as for IPA reads. Add to `config.json`:

  ```json
  "passes": {
    "tweakFiles": { "maxPerRun": 300 },
    "settingsBundles": { "maxPerRun": 300 },
    "extensionTypes": { "maxPerRun": 500 },
    "appIcons": { "maxPerRun": 200 }
  }
  ```

  `src/config.js` validates it: an object, each value a whole number of 0 or more.
- Implement the `newer` merge rule in `src/state-files.js` (private-state/03), and a helper that adds one row per pass store (rule `newer`, seed yes). Steps 13–16 each register their store through it.
- `docs/design.md` updated: *IPA inspection* (passes), *Config* (`passes`) and *Code and tests*.
- Touches `src/cli.js`, `src/pipeline.js`, `src/config.js`, `config.json` and `src/state-files.js`: see the roadmap's shared-files table. No change to `src/seed-upload.js`.

**Acceptance**

- Tests with a fake pass cover: key selection, budget, no budget in `seed`, retry spacing, resume, a host in backoff, `checkedAt` written, the store compacted, and two copies of a store merged by `newer`.
- Config tests: `passes` missing, a negative or fractional `maxPerRun`.

## Comments

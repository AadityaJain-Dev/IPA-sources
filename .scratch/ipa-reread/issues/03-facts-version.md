# 03: Facts version and re-read selection

Status: ready-for-agent
Blocked by: nothing

Spec: [../spec.md](../spec.md), *Facts version and the re-read*

Test-first, in `src/facts-store.js`, `src/inspector.js` and `src/cli.js`.

- One constant, `FACTS_VERSION`, set to **1** (roadmap decision 17). It becomes 2 only when steps 10 and 11 have both landed. Records without `factsVersion` are version 1; new records get `factsVersion: FACTS_VERSION`.
- Every function that compares versions takes the current version as an option, defaulting to `FACTS_VERSION`, so tests inject 2.
- `selectWork` takes an `upgrade` option. With it (the seed only), `ok` records below the current version are work, after never-tried URLs and due retries and before due rechecks. Without it (the daily build), they are skipped as today.
- An upgrade that fails keeps the old `ok` record. A failure never replaces facts that exist; the URL is tried again on the next seed.
- `pickRecord`: between two `ok` records the higher `factsVersion` wins, then the newer read.
- The seed report shows records below the current version, per host.
- `docs/design.md` *Local seed run* and *Failure handling* updated. **Facts version** added to `GLOSSARY.md`.
- Touches `src/facts-store.js`, as does private-state/07, and `src/cli.js`: see the roadmap's shared-files table.

**Acceptance**

- Tests (with version 2 injected) cover: work order with upgrades, the daily build skipping upgrades, a failed upgrade keeping its version 1 record, merging version 1 with version 2 in both orders.
- A test pins `FACTS_VERSION` at 1, so the step that changes it changes the test.

## Comments

- Added beyond the ticket: an upgrade read that succeeds but no longer gets the bundle ID the old record has (a damaged or unchecked IPA) counts as a failed upgrade, so the old record stays. Without it, a verified build could turn unverified.

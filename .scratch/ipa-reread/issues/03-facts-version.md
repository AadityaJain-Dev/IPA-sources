# 03: Facts version and re-read selection

Status: ready-for-agent
Blocked by: nothing

Spec: [../spec.md](../spec.md), *Facts version and the re-read*

Test-first, in `src/facts-store.js`, `src/inspector.js` and `src/cli.js`.

- `FACTS_VERSION = 2` (one constant). Records without `factsVersion` are version 1.
- `selectWork` takes an `upgrade` option. With it (the seed only), `ok` records below `FACTS_VERSION` are work, after never-tried URLs and due retries and before due rechecks. Without it (the daily build), they are skipped as today.
- An upgrade that fails keeps the old `ok` record. A failure never replaces facts that exist; the URL is tried again on the next seed.
- `pickRecord`: between two `ok` records the higher `factsVersion` wins, then the newer read.
- The seed report shows records below the current version, per host.
- `docs/design.md` *Local seed run* and *Failure handling* updated.

**Acceptance**

- Tests cover: work order with upgrades, the daily build skipping upgrades, a failed upgrade keeping its version 1 record, merging version 1 with version 2 in both orders.

## Comments

# 01: The App Store lookup step

Status: ready-for-agent
Blocked by: nothing

Spec: [../spec.md](../spec.md) (its *Decisions* are the rules)

Test-first. A step in the daily run, after the IPA facts are known, that keeps one record per real bundle ID in a new **Backend** store, `app-store.jsonl`.

- `src/app-store.js`: picks the bundle IDs due (no record, or `checkedAt` 30+ days old, oldest first, at most `max(200, ceil(total / 30))`), builds the requests (`id=` for records with a `trackId`, `bundleId=` for the rest; `us`, then `cn`, `jp`, `kr` for what is still missing), and turns each answer into records with only the allowlisted keys. Pure functions, with the fetch passed in.
- Requests go through the polite fetch rules: one at a time to `itunes.apple.com`, 3.5 seconds apart, one retry after 30 seconds. Put the numbers in `config.json`.
- An app the store stopped returning gets `missingSince` and keeps its last facts; one that comes back loses it.
- The run report gets one line: requests, found, missing, failed.
- The seed commands carry `app-store.jsonl` to and from the **Backend** like the other stores.
- `docs/adr/0006-app-store-lookup.md`: why this repository reads Apple's lookup API although [ADR-0004](../../../docs/adr/0004-read-only-json.md) reads only the **Aggregate Repo** and feeds (it brings no **Entries**, only details of apps already listed, and it is Apple's public JSON API, not scraping). AGENTS.md's "reads JSON" rule gets one sentence pointing to it. `docs/design.md` gets the step and the store.

**Acceptance**

- Tests, with a fake fetch, cover: a new bundle ID found in `us`; one found only in `jp`; one found nowhere (a `missing` record); a due record checked by `id`; a record under 30 days not asked; the per-run cap; a `502` retried once, then left unchanged; an answer missing `results`; a key outside the allowlist never stored; `missingSince` set and cleared.
- A run whose every lookup fails still publishes, with the failure in the report.
- Nothing in `site/` or any **Source File** changes (steps 02 and source-categories 01 publish from the store).

Breaking for users: none. Nothing is published.

## Comments

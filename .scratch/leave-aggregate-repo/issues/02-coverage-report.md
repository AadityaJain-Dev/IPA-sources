# 02: Coverage table

Status: ready-for-agent
Blocked by: 01, private-state/03

Spec: [../spec.md](../spec.md), *Coverage table*

Test-first. A pure module, `src/coverage.js`, plus the report and state wiring.

- `coverage({ aggregateEntries, feedEntries, facts, classify })`, per **Source**, gives:
  - the **Aggregate Repo**'s **Entries**
  - how many of those the feeds also gave, matched by **Facts key**, or by bundle ID + `version` + `buildVersion`. The bundle ID is the IPA's real one when its facts are `ok`, else the JSON's
  - what is missing
  - what the feeds add
  - whether the **Source** has a direct feed
- In `both` mode, the run report gets the table. **Sources** without a direct feed are listed apart, as depending on the **Aggregate Repo**.
- `_state/coverage.json` keeps one summary per day for 30 days. Add it to private-state/03's list of state files (merge rule: union by date, newer wins).
- `docs/design.md`:
  - *Run report*: the coverage table
  - *Outputs*: `_state/coverage.json`
- Touches the new `src/coverage.js`, `src/site.js` (report), `src/pipeline.js` and private-state/03's state-file list.

**Acceptance**

- A fixture with these **Sources** gives the right numbers:
  - one fully covered
  - one partly covered
  - one with no direct feed
  - one matched only through the IPA's real bundle ID, where the JSON's bundle ID differs
- `coverage.json` drops days older than 30.
- In `aggregate` mode the report has no table.

## Comments

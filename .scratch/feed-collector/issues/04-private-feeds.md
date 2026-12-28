# 04: Private feeds from the Backend's bridges.json

Status: needs-info
Blocked by: 02, private-state/04

Spec: [../spec.md](../spec.md), *Private feeds*

Test-first.

- For each `"<slug>": "private"` in `feeds.json`, read its URL from `bridges.json` in the state folder (the **Backend**'s checkout). `bridges.json` is `{ "<slug>": "<HTTPS feed URL>" }`.
- Read it like any feed (step 02), with the slug as the polite fetcher's `label`.
- A missing file, missing slug or non-HTTPS URL fails that feed with "private feed URL missing" or "private feed URL invalid". The run goes on.
- The URL never reaches the report, the step summary, logs, error messages, `index.json` or a Source File's own fields. Download links inside the feed's **Entries** are published as for any feed.
- Add `bridges.json` to private-state/03's list of state files, with the rule "the **Backend**'s copy wins; a local seed downloads it and never uploads it", so a seed covers private feeds too.
- `docs/design.md`: *Feeds* (private feeds) and *Outputs* (`bridges.json` in the **Backend**, read only).
- Touches `src/feed-collector.js` and private-state/03's state-file list.

**Acceptance**

- A private feed in a test `bridges.json` lands its **Entries** in its **Source**.
- Missing `bridges.json` and missing slug each give a failed feed and a green run.
- A test that captures the report, the logs and every error string for a run with a failing private feed finds no part of its URL or host.

## Comments

- 2026-12-28: on hold. The maintainer has no private feed to add yet.

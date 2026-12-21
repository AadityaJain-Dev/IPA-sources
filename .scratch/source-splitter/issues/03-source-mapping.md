# 03 Source mapping and sources.json bootstrap

Status: ready-for-agent
Type: task
Blocked by: 01

Spec: "Sources". ADR-0001.

## Do
- `sources.json` format: `{ "sources": [{ slug, name, kind, match: [...], iconURL?, website? }], "variantOverrides": [] }`.
- `src/sources.js`: **Download Origin** of a URL (`telegram:<handle>` for `fastsign.dev/d/<id>/<handle>/…`, `github:<owner>/<repo>`, `host:<host>`), and classification of **Entries** into **Sources**, else **Unclassified** (slug `unclassified`). Report unknown origins.
- Validate `sources.json`: unique slugs, slug format `[a-z0-9-]+`, no rule matching two **Sources**, `unclassified` reserved.
- `scripts/bootstrap-sources.js`: one-time generator from a local `repo.json` (Telegram handles + origins with ≥3 **Entries**), names from the fastsign.dev homepage list where known. Output for human review.

## Done when
- Unit tests for origin parsing and classification.
- A generated `sources.json` committed **for the user to review** (slugs are permanent once published).

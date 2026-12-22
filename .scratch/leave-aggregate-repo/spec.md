# Leave the Aggregate Repo: read its feeds ourselves, then make it optional

Status: needs-triage

Written 2026-12-22 (from own-collection part 4). Part of the [roadmap](../roadmap.md). Vocabulary: [GLOSSARY.md](../../GLOSSARY.md), plus **Upstream**, **Collector** and **Bridge** as the roadmap defines them.

## Goal

If the **Aggregate Repo** disappears, changes format or blocks us, every **Source File** keeps updating with the same slugs and **Variant IDs**, as far as its **Upstreams** allow.

## Why

- Today everything comes from one URL. If it goes, every **Source File** stops updating the same day.
- fastsign.dev is behind Cloudflare. On 2026-12-22 it served `curl`'s default User-Agent a block page; `ipa-sources-bot` still gets through, but that can change without notice.
- The 14 Telegram channels exist here only through fastsign's proxy. Without it, their new builds stop until a **Bridge** mirrors them ([telegram-bridge](../telegram-bridge/spec.md)).

## Design

A **Source** *has a direct Upstream* when a `feed` **Upstream**, a `github` **Upstream** or an approved **Bridge** gave it **Entries** in the last run. A `telegram` or `website` **Upstream** without an approved **Bridge** is recorded only, and does not count.

### Input mode

`config.json` gets `input`: `aggregate` (today), `both`, or `own`.

- `aggregate`: the **Aggregate Repo** plus any direct **Upstreams**, and only its failure stops publishing (today's behaviour after [collect-step](../collect-step/spec.md)).
- `both`: the same inputs, plus a coverage table in every report (below).
- `own`: the **Aggregate Repo** is read only for **Sources** no **Upstream** covers, and its failure no longer stops publishing; it becomes one failing **Upstream** among others.

### Coverage table

For each **Source**: **Entries** in the **Aggregate Repo** today; how many of those the direct **Upstreams** also gave (same download URL, or same bundle ID and `version`+`buildVersion`); what is missing; what we have that it lacks. Kept for 30 days in `_state/coverage.json`, so the switch rule can look back.

### Telegram channels

Each of the 14 channels gets a `telegram` **Upstream** file with its handle and `sourceSlug` and no `bridge`. The coverage table then names them as depending on the **Aggregate Repo**. When a **Bridge** is approved for one, its builds start arriving directly.

### Switch rule

- Switch to `own` when every **Source** that has a direct **Upstream** shows at least 99% coverage for 14 days in a row. **Sources** with no direct **Upstream** (Telegram channels without a **Bridge**) keep coming from the **Aggregate Repo**, and the report lists them.
- **If the Aggregate Repo dies first**, switch to `own` at once. The archive keeps every **Source File** whole; only new builds from **Sources** without a direct **Upstream** stop.

## Non-goals

- No new reader: this needs only [feed-collector](../feed-collector/spec.md) (and [github-collector](../github-collector/spec.md) for GitHub-hosted apps, which already arrive through **Developer Sources**).
- No re-hosting of fastsign's Telegram files (the roadmap's boundary).

## Rules this must keep

- Never change a published identity: the same **Source Files**, slugs and **Variant IDs** in every mode.
- Versions newest-first, with no repeated `version`+`buildVersion`, across both inputs.

## Steps

| # | Step | Blocked by | Status |
| --- | --- | --- | --- |
| 01 | [The input setting](issues/01-input-mode.md) | feed-collector/02 | ready-for-agent |
| 02 | [Coverage table](issues/02-coverage-report.md) | 01 | ready-for-agent |
| 03 | [Record the 14 Telegram channels](issues/03-telegram-upstreams.md) | collect-step/02 | ready-for-agent |
| 04 | [Run both, then switch](issues/04-switch-to-own.md) | 02, 03, feed-collector/05 | ready-for-human |

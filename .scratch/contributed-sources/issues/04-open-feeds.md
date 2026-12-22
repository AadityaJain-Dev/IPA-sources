# 04: Open feeds to contributors

Status: needs-triage

Spec: [../spec.md](../spec.md), Design part 5 (checks added as each kind opens), decisions 16 and 21. Needs ticket 03 and the Feed **Collector** ([direct-sources](../../direct-sources/spec.md) part 2, the same as [own-collection](../../own-collection/spec.md) part 2).

## What to build

- The `feed` field in a **Source** file (named by the Feed **Collector**), so a contributor can add an AltStore-format feed that the **Aggregate Repo** does not read.
- `source:check` for feeds: HTTPS only, `robots.txt`, no bot-check page, the feed parses, up to 3 IPAs reachable with one partial read each, and no other **Source** owns the **Download Origin** (if one does, the report says the feed will add builds to that **Source**). Count the IPAs not yet in the published facts store; above 1,000 the report says the maintainer must seed it first.
- Mark feeds as open in both guides, with an example **Source** file.

## Acceptance

- A contributed feed whose links point to `github.com/<owner>/…` adds its builds to `github-<owner>`, and no published **Entry** moves (ADR-0001).
- A feed with more than 1,000 unread IPAs is reported as needing a seed.

## Comments

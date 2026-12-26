# Entry archive: keep every Entry ever seen

Status: needs-triage

Written 2026-12-22 (from own-collection, part 1). Part of the [roadmap](../roadmap.md). Vocabulary: [GLOSSARY.md](../../GLOSSARY.md).

## Goal

A build stays in its **Source File** for as long as its IPA can still be downloaded, whatever happens upstream: the **Aggregate Repo** drops it, a feed shrinks, a **Collector** fails, or the **Aggregate Repo** disappears. This is the cheapest safety step on the roadmap, and it needs nothing else.

## What is true today

- Each run builds the **Source Files** from that day's `repo.json` only. An **Entry** the **Aggregate Repo** drops disappears the next day.
- The **Aggregate Repo** keeps history itself (Neoncat's feed lists 286 builds; the **Aggregate Repo** has 1,803 **Entries** from it), but we cannot see its rule for dropping builds.
- `repo.json` is about 20 MB. The facts store, `_state/ipa-facts.jsonl`, is 8.8 MB, written sorted so git stores small daily differences.

## Design

- **File.** `_state/entries.jsonl`, wherever `_state` lives (the private data repository once [private-state](../private-state/spec.md) lands): one line per download URL ever collected, sorted by URL, written like the facts store (append during the run, compact at the end).
- **A line** holds the raw **Entry** as collected (the **Aggregate Repo**'s shape, before cleaning), `firstSeen` and `lastSeen` (dates), and `from`: the **Collectors** or **Upstreams** that listed it on `lastSeen` (just `aggregate` until [collect-step](../collect-step/spec.md)).
- **Keyed by download URL.** An **Entry** collected again overwrites its line and moves `lastSeen`. A file replaced at the same URL (a reused GitHub tag, a website's fixed `/ios.ipa`) therefore keeps one line, the newest.
- **Classification is not stored.** Each run classifies every archived **Entry** with the current rules, as today. A new rule can then take **Unclassified** **Entries**, and the archive never pins a **Source**.
- **What is published.** Every archived **Entry** whose IPA is not `unreadable` in the facts store. An **Entry** that no input lists any more stays until its IPA is marked `unreadable` (3 failed reads, then the weekly recheck); a later good recheck brings it back, as `unreadable` already works.
- **`excludedOrigins`** still applies to archived **Entries**: an excluded origin is never published, archived or not.
- **Cleaning** (`stripDescriptionPatterns`, dropping `news`) runs on archived **Entries** as on fresh ones, so a changed pattern applies to old lines too.
- **Sanity check.** The `minEntryRatio` check stays on what the inputs returned this run, not on the archive: a broken `repo.json` still stops the run.
- **Seed and copies.** `npm run seed`, `seed:upload` and `seed:download` move `_state/entries.jsonl` with the facts store, merged by URL (the newer `lastSeen` wins).
- **Report.** The run report says how many **Entries** were published only from the archive (listed by no input today), per **Source**.

## Non-goals

- No new inputs. That is [collect-step](../collect-step/spec.md) and the **Collectors**.
- No re-hosting: archived **Entries** link where they always linked.

## Risks

- **Size.** About 20 MB at the start, growing with every new build. Above 50 MB GitHub warns on push. If it gets there, split the file by the first character of the URL's host (still sorted), which keeps diffs small.
- **Lists grow.** **Source Files** get longer as history accumulates, as the **Aggregate Repo**'s own history already shows. Stores never sort, so newest-first ordering must hold across archive and fresh **Entries**.

## Rules this must keep

- Versions newest-first, with no repeated `version`+`buildVersion` in one app: the existing `orderBuilds` runs on archived and fresh **Entries** together.
- No filtering by age. Archived **Entries** are labelled like any other.
- Never change a published identity: archived **Entries** keep their **Variant IDs** through `_state/variants.json`.

## Steps

| # | Step | Blocked by | Status |
| --- | --- | --- | --- |
| 01 | [The archive file and its merge rules](issues/01-archive-store.md) | nothing | ready-for-agent |
| 02 | [Build Source Files from the archive](issues/02-publish-from-archive.md) | 01 | ready-for-agent |
| 03 | [Move the archive with the seed commands](issues/03-archive-seed-commands.md) | 01 | ready-for-agent |

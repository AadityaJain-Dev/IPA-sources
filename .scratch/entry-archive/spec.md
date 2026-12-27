# Entry archive: keep every Entry ever seen

Status: ready-for-agent

Written 2026-12-22 (from own-collection, part 1). Rewritten after triage on 2026-12-27. Part of the [roadmap](../roadmap.md); its *Triage decisions* win over this spec. Vocabulary: [GLOSSARY.md](../../GLOSSARY.md).

## Goal

A build stays in its **Source File** for as long as its IPA can still be downloaded, whatever happens upstream:

- the **Aggregate Repo** drops it
- a feed shrinks
- a **Collector** fails
- the **Aggregate Repo** disappears

This is the cheapest safety step on the roadmap, and it needs nothing else.

## What is true today

- Each run builds the **Source Files** from that day's `repo.json` only. An **Entry** the **Aggregate Repo** drops disappears the next day.
- The **Aggregate Repo** keeps history itself (Neoncat's feed lists 286 builds; the **Aggregate Repo** has 1,803 **Entries** from it), but we cannot see its rule for dropping builds.
- `repo.json` is about 25 MB. The facts store, `_state/ipa-facts.jsonl`, is about 10 MB, written sorted so git stores small daily differences.
- The fastsign Telegram proxy's `/d/<token>/` part changes about daily, which gives about 2,200 **Entries** a new URL each day. The facts store already keys records by **Facts key** (`factsKey`, `src/facts-store.js`).
- Inspection and `markAndPrune` use only `ipaURLs(aggregate.apps)` (`src/pipeline.js`). The seed reads only the **Aggregate Repo**.
- `orderBuilds` (`src/variants.js`) breaks date ties by input order, so the order **Entries** are handed in shows in the Source Files.

## Design

- **File.** `_state/entries.jsonl`, in the state folder (the **Backend** once [private-state](../private-state/spec.md) step 04 lands). One line per **Facts key** ever collected, sorted by **Facts key**, written like the facts store: append during the run, compact at the end.
- **A line** holds:
  - `key`: the **Facts key**
  - `entry`: the raw **Entry** as collected (the **Aggregate Repo**'s shape, before cleaning), with the newest real `downloadURL`
  - `firstSeen` and `lastSeen`: dates
  - `from`: a map from each input that listed it on `lastSeen` to its position in that input's list: `{ "aggregate": 1234 }`, and `"feed:<slug>": n` once feeds exist
  - `sourceSlug`, once [collect-step](../collect-step/spec.md) step 04 sets it: kept from the first line and never changed
- **Keyed by Facts key** (roadmap decision 14). An **Entry** collected again overwrites its line's `entry`, `lastSeen` and `from`, and keeps `firstSeen` and `sourceSlug`. The same file under a new fastsign token is therefore one line, with the newest URL. A file replaced at the same URL (a reused GitHub tag, a website's fixed `/ios.ipa`) is also one line, the newest.
- **Classification is not stored.** Each run classifies every archived **Entry** with the current rules, as today. A new rule can then take **Unclassified** **Entries**, and the archive never pins a **Source**. `sourceSlug` is an input to classification, not its result.
- **What is published.** Every archived **Entry** whose IPA is not `unreadable` in the facts store and whose origin is not in `excludedOrigins`. An **Entry** that no input lists any more stays until its IPA is marked `unreadable` (3 failed reads, then the weekly recheck). A later good recheck brings it back, as `unreadable` already works.
- **Order handed to Classify.** First the **Entries** this run's inputs list, by their first input (`aggregate`, then feeds in slug order) and their position in it. Then the archive-only **Entries**, in **Facts key** order. With an empty archive this is exactly `repo.json`'s order, so `orderBuilds` keeps every tie as today.
- **Inspection, pruning and the seed** (decision 15) cover every archived **Entry** not from an excluded origin: the published ones, and the `unreadable` ones waiting for their weekly recheck. `ipaURLs`, `markAndPrune`, `factTotals`, `neverAttempted` and `countCorrections` all take that list. An `unreadable` record is therefore never pruned while its **Entry** is archived. Otherwise the pruned **Entry** would come back as never tried and loop. private-state/07 then archives only facts records that no archived **Entry** points to.
- **Cleaning** (`stripDescriptionPatterns`, dropping `news`) runs on archived **Entries** as on fresh ones, so a changed pattern applies to old lines too.
- **Sanity check.** The `minEntryRatio` check stays on what the inputs returned this run, not on the archive, so a broken `repo.json` still stops the run. `index.json`'s **Aggregate Repo** count stays the count of `repo.json`.
- **Seed and copies** (step 03):
  - `npm run seed`, `seed:upload` and `seed:download` move `_state/entries.jsonl` with the facts store, merged by **Facts key**.
  - Merge rule: per key, the newer `lastSeen` wins; `firstSeen` is the earlier one; `sourceSlug` comes from the earlier line.
  - The seed downloads the archive first, so it inspects archived URLs too.
  - The file joins private-state/03's list of state files.
- **Report.** The run report says how many **Entries** were published only from the archive (listed by no input today), per **Source**.

## Non-goals

- No new inputs. That is [collect-step](../collect-step/spec.md) and the **Collectors**.
- No re-hosting: archived **Entries** link where they always linked.

## Risks

- **Size.** About 25 MB at the start, growing with every new build. Above 50 MB GitHub warns on push. If it gets there, split the file by the first character of the URL's host (still sorted), which keeps diffs small.
- **Lists grow.** **Source Files** get longer as history accumulates, as the **Aggregate Repo**'s own history already shows. Stores never sort, so newest-first ordering must hold across archive and fresh **Entries**.
- **Old fastsign tokens.** An archive-only fastsign **Entry** keeps its last token URL. Its facts record is `ok`, so nothing reads it again. If the token monitor shows that old tokens stop downloading, such **Entries** need a rule (open; see [aggregate-repo.md](../../docs/aggregate-repo.md)).

## Rules this must keep

- Versions newest-first, with no repeated `version`+`buildVersion` in one app: the existing `orderBuilds` runs on archived and fresh **Entries** together.
- No filtering by age. Archived **Entries** are labelled like any other.
- Never change a published identity: archived **Entries** keep their **Variant IDs** through `_state/variants.json`.

## Steps

| # | Step | Blocked by | Status |
| --- | --- | --- | --- |
| 01 | [The archive file and its merge rules](issues/01-archive-store.md) | nothing | ready-for-agent |
| 02 | [Build, inspect and prune from the archive](issues/02-publish-from-archive.md) | 01 | ready-for-agent |
| 03 | [The archive in the seed commands](issues/03-archive-seed-commands.md) | 02, private-state/05 | ready-for-agent |

## Comments

> *This was generated by AI during triage.*

- The archive is keyed by **Facts key** and keeps the newest real URL (roadmap decision 14; reviewer finding C1). Keyed by raw URL, the fastsign token would have added about 2,200 lines a day.
- Inspection, pruning and the seed cover every archived **Entry** (decision 15; reviewer finding C2). `unreadable` ones are included so their records are never pruned into a loop.
- `from` keeps each input's position. Fresh **Entries** then keep `repo.json`'s order for ties, and the first run's output is unchanged.
- Step 03 waits for step 02 and for private-state/05 (decision 11), and adds the file to private-state/03's list of state files.
- New risk: archive-only fastsign **Entries** keep their last token URL.

# 07: Archive old facts records instead of deleting them

Status: ready-for-agent
Blocked by: 04, ipa-reread/21 (03 is done)

Spec: [../spec.md](../spec.md), *Keep instead of prune*

Test-first, in `src/facts-store.js` (`markAndPrune`). Waits for step 04, so `ipa-facts-archive.jsonl` never lands on the public `publish` branch.

- A record that **no published Entry** points to for more than `pruneAfterDays` moves to `ipa-facts-archive.jsonl` in the same state folder (sorted, append then compact) instead of being deleted. A record that comes back moves back to the live store.
- "Published" means every **Entry** the build will publish: the **Aggregate Repo**'s today, and the **Entry** archive's and the feeds' once they exist (roadmap decision 15). `markAndPrune` takes that set from the pipeline, so later inputs join without a change here.
- Add `ipa-facts-archive.jsonl` to `STATE_FILES` (step 03): rule `facts`, seed yes.
- `docs/design.md` *Failure handling* updated, and the report line "removed after 30 days" becomes "archived after 30 days".
- Touches `src/facts-store.js`, as does ipa-reread/03 (see the roadmap's shared-files table).

**Acceptance**

- Tests: archived after the window, kept while any published **Entry** still points to it, back when listed again, the archive sorted and compacted, counts in the report, the new `STATE_FILES` entry.

## Comments

> *This was written by AI while implementing the ticket (2026-12-27).*

**Archive format: a folder of 16 files, `ipa-facts-archive/`, not the single `ipa-facts-archive.jsonl` the ticket and spec name.**

- Today's prune counts give no rate to estimate from: the first records were saved on 2026-12-21 and the window is 30 days, so nothing can have been pruned before about 2027-01-20.
- At about 1.7 kB a record, one file passes GitHub's 50 MiB warning at about 30,000 records and its 100 MiB block at about 60,000. The store holds about 17,000 today, the archive only grows, and one large **Source** changing its URLs (AppTesters: 10,740 **Entries**) would add about 18 MB at once. Fuller records (ipa-reread/02 estimated about 2.5 kB) bring those numbers closer.
- A blocked file would stop the daily **Backend** push. The split costs no new format code: the archive is opened with `openFactsStore` and merged by the same `facts` rule.

**Other choices**

- A returning record is moved back *before* the reads (`restoreArchived`), in `build` and in `seed`. `markAndPrune` runs after the reads, so doing it there would download the IPA again first. `seed` still never archives.
- A move writes the copy before removing the original, so an interrupted run leaves a record in the store, the archive or both. Both become one by `pickRecord`.
- An archived record keeps `missingSince`, the day it went missing. A restored one loses it.
- `markAndPrune` keeps its name. Its `pruned` count is now `archived`.
- The report counts records from the archive as "back", and says how many.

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

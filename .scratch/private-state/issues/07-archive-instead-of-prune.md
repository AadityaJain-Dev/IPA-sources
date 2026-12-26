# 07: Archive old facts records instead of deleting them

Status: ready-for-agent
Blocked by: nothing

Spec: [../spec.md](../spec.md), *Keep instead of prune*

Test-first, in `src/facts-store.js` (`markAndPrune`).

- A record missing for more than `pruneAfterDays` moves to `ipa-facts-archive.jsonl` in the same state folder (sorted, append then compact) instead of being deleted. A record that comes back moves back to the live store.
- Moving it with the seed commands is handled by private-state/05.
- `docs/design.md` *Failure handling* updated.
- Touches `src/facts-store.js`, as does ipa-reread/03 (see the roadmap's shared-files table).

**Acceptance**

- Tests: archived after the window, back when listed again, the archive sorted and compacted, counts in the report.

## Comments

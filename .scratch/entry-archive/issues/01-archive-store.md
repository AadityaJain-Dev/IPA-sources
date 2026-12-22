# 01: The archive file and its merge rules

Status: ready-for-agent
Blocked by: nothing

Spec: [../spec.md](../spec.md)

Test-first, as a module like `src/facts-store.js`.

- Read, append and compact `_state/entries.jsonl`; ignore an unparseable last line; merge two archives by URL (newer `lastSeen` wins).
- No pipeline change yet.

**Acceptance**

- Tests cover: a new URL, the same URL again (one line, `lastSeen` moved), a replaced file at the same URL, sorting, a damaged last line, merging.

## Comments

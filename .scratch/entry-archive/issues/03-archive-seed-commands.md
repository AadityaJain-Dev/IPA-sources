# 03: Move the archive with the seed commands

Status: ready-for-agent
Blocked by: 01

Spec: [../spec.md](../spec.md)

- `seed:upload` and `seed:download` include `_state/entries.jsonl`, merged by URL.
- Update README (*Running it*) and `docs/design.md` (*Local seed run*).

**Acceptance**

- Upload then download on a fresh clone gives the same archive; two archives with different lines merge into the union.

## Comments

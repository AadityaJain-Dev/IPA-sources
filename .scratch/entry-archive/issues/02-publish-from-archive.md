# 02: Build Source Files from the archive

Status: ready-for-agent
Blocked by: 01

Spec: [../spec.md](../spec.md)

Test-first.

- Each run adds today's `repo.json` **Entries** to the archive, then builds from every archived **Entry** that is not `unreadable` (and not from an excluded origin).
- The first run with an empty archive fills it from today's `repo.json`, so the output that day is unchanged.
- Add the run-report line (archive-only **Entries** per **Source**).
- Update `docs/design.md` (*Pipeline*, *Outputs on the `publish` branch*).

**Acceptance**

- An **Entry** missing from the next `repo.json` is still published; once its facts say `unreadable` it is not.
- A trial build on today's `repo.json` with an empty archive writes the same **Source Files** as before.

## Comments

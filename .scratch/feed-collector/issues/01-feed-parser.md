# 01: Parse every feed shape into Entries

Status: ready-for-agent
Blocked by: nothing

Spec: [../spec.md](../spec.md)

Test-first, a pure module with fixtures in `test/fixtures/feeds/` (small, hand-trimmed copies of each shape).

- AltStore `apps[].versions[]`, flat AltStore, ESign, Feather → **Entries** in the **Aggregate Repo**'s shape.
- Skip and count versions without an HTTPS `downloadURL`; never throw on odd fields, only on a document that is not a feed.

**Acceptance**

- Each shape's fixture gives the expected **Entries**; a non-feed document is reported as unparseable.

## Comments

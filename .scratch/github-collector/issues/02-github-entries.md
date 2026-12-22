# 02: Build Entries from GitHub assets

Status: ready-for-agent
Blocked by: 01

Spec: [../spec.md](../spec.md)

Test-first.

- Inspect new assets inside the **Collector** (within the budget), fill the table above, add `• Pre-release` to the **Facts Summary**, and return **Entries** to *Collect*.
- Add `github` to `collectors` in `config.json`.
- Update `docs/design.md`.

**Acceptance**

- An asset becomes an **Entry** with the IPA's bundle ID and version; an unreadable one is reported, not published.

## Comments

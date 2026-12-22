# 04: Approved Bridges

Status: ready-for-agent
Blocked by: 02, collect-step/04

Spec: [../spec.md](../spec.md)

Test-first.

- `bridges.json` (empty to start) and its checks; read `bridge` feeds of `telegram` and `website` **Upstreams** only when approved; set `sourceSlug`; add the Facts Summary line.
- Report Bridges awaiting approval.
- Update `docs/design.md` (*Facts Summary*, *Sources*).

**Acceptance**

- An unapproved Bridge is not fetched at all; an approved one lands its **Entries** in the named **Source** with the right Facts Summary line.

## Comments

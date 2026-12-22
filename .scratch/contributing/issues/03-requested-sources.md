# 03: Record Telegram and website Sources as requested

Status: ready-for-agent
Blocked by: 02, collect-step/02

Spec: [../spec.md](../spec.md)

Test-first.

- Extend the check to `upstreams/` files (*Every file*, and *A Telegram or website Upstream without a Bridge*), and run it in `test.yml` for changed `upstreams/` files.
- `requested` in `index.json` and the "Requested, not yet readable" list on the index page.
- Guides: Telegram channels and websites can now be recorded by pull request; link "Running a Bridge".

**Acceptance**

- A `telegram` **Upstream** whose **Source** has no **Entries** appears in the requested list and has no **Source File**; one whose channel the **Aggregate Repo** already carries does not appear there.

## Comments

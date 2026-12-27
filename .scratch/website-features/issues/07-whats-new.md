# 07: What's new feed

On hold (2026-12-27): the website stays as it is until the IPA re-read and the move to the Backend are done; then it is redesigned. See roadmap decision 23.

Status: needs-triage
Blocked by: 01, entry-archive/02, private-state/07

Spec: [../spec.md](../spec.md), *"What's new" feed*

- One site-wide static Atom file, `site/feed.xml`, of new **Variants** and versions by first-seen date, capped to the latest 100 items.
- Escaped, valid XML. Linked from the index page.

**Acceptance**

- Tests: ordering, the cap, escaping, a valid feed.

## Comments

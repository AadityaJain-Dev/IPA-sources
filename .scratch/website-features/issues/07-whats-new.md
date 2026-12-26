# 07: What's new feed

Status: ready-for-agent
Blocked by: 01, entry-archive/02, private-state/07

Spec: [../spec.md](../spec.md), *"What's new" feed*

- A static Atom file (`site/feed.xml`, maybe one per **Source**) of new **Variants** and versions by first-seen date, capped to the latest 100 items.
- Escaped, valid XML. Linked from the index page.

**Acceptance**

- Tests: ordering, the cap, escaping, a valid feed.

## Comments

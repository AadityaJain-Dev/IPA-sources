# 03: Search

On hold (2026-12-27): the website stays as it is until the IPA re-read and the move to the Backend are done; then it is redesigned. See roadmap decision 23.

Status: needs-triage
Blocked by: 02

Spec: [../spec.md](../spec.md), *Search*

- A small JSON index (name, official and real bundle ID, `itemId`, page path, icon path) and a Svelte search island.
- Accepts a name, a bundle ID, an App Store link (`/id(\d+)/`) or a bare number. Results link to app pages.
- Index size is kept small (measure it; split it by first letter if it passes a few hundred KB).

**Acceptance**

- Tests for query parsing (link, number, bundle ID, name).
- The index has no fields beyond those listed.

## Comments

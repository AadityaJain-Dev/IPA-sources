# 06: Source quality figures

On hold (2026-12-27): the website stays as it is until the IPA re-read and the move to the Backend are done; then it is redesigned. See roadmap decision 23.

Status: needs-triage
Blocked by: 01, website-framework/02

Spec: [../spec.md](../spec.md), *Source quality figures*

- Per **Source**, on the index page and in `index.json`:
  - dead-link share (`unreadable`)
  - damaged builds
  - how often the JSON was corrected by the IPA. Per-**Source** counts do not exist yet (the run counts them in total only: `src/pipeline.js` ~209, `src/site.js` ~92–94), so this step adds them.
  - age of the newest build: the newest **Entry** date
- Shown as plain figures beside the **Trust Level**. They never change it.

**Acceptance**

- Tests for each figure on fixtures. The index page shows them, and `docs/design.md` is updated.

## Comments

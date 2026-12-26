# 02: Categories on the website

Status: needs-triage
Blocked by: 01

Spec: [../spec.md](../spec.md)

Test-first.

- `index.json`: each **Source** gets `categories`, the number of published apps per category (all eight keys; an app without a `category` counts as `other`).
- `index.html`: a category filter beside the type filter, with AltStore's display names, kept in the URL hash. It shows **Sources** with at least one app in any chosen category; none chosen shows all. Each row shows its two largest categories other than `other`.
- The names and the order come from the same table as step 01, so the site and the **Source Files** never disagree.
- The filter logic lives in `src/page/logic.js` and is tested there, like the existing filters. No request to another site and nothing inline (the page's Content-Security-Policy stays as it is).
- Update `docs/design.md` (*Outputs on the `publish` branch*: `index.json` fields and the `index.html` filters).

**Acceptance**

- `npm test` passes, and a trial build's page filters by category.

## Comments

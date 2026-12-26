# 02: Port the index page

Status: ready-for-agent
Blocked by: 01

Spec: [../spec.md](../spec.md)

- Rebuild `index.html` as an Astro page with a Svelte island for filters, sorting, the URL hash, checkboxes and the bulk-import list.
- Same behaviour as `docs/design.md` (*Outputs*, `index.html` list), including:
  - the rows written into the HTML, so it works without JavaScript
  - the popovers, mobile cards and "Copy list" button
  - reduced motion
- Shared layout pieces (head with the security policy, header, footer) become components the feature pages reuse.
- Remove `src/page/page.js` and `write.js` once the new page matches. Keep `logic.js`, and its tests.

**Acceptance**

- A parity checklist from `docs/design.md`, ticked in the PR.
- `logic.js` tests pass unchanged.
- The built page passes step 03's checks.

## Comments

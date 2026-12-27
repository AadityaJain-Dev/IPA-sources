# 02: Port the index page

On hold (2026-12-27): the website stays as it is until the IPA re-read and the move to the Backend are done; then it is redesigned. See roadmap decision 23.

Status: needs-triage
Blocked by: 01

Spec: [../spec.md](../spec.md)

- Rebuild `index.html` as an Astro page with a Svelte island for filters, sorting, the URL hash, checkboxes and the bulk-import list.
- Same behaviour as `docs/design.md` (*Outputs*, `index.html` list), including:
  - the rows written into the HTML, so it works without JavaScript
  - the popovers, mobile cards and "Copy list" button
  - reduced motion
- Shared layout pieces (head with the security policy, header, footer) become components the feature pages reuse.
- Remove `src/page/page.js` and `write.js` once the new page matches, and remove `writePage` from `src/pipeline.js`. Keep `logic.js`, and its tests.
- Port `test/page.test.js` to the new page.
- Decide what happens to `client.js` and `lucide.js`.
- Update `docs/design.md` ~297 and ~320 (the list of published site files and how the page is built).

**Acceptance**

- A test over the built HTML checks the behaviours listed in `docs/design.md` (no hand checklist).
- `logic.js` tests pass unchanged.
- The built page passes step 03's checks.

## Comments

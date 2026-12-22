# Index page redesign: filtering and a more polished look

Status: needs-triage

Parked idea, raised 2026-12-22. Today `site/index.html` is one plain table written by `renderIndexHTML` in `src/site.js`. With about 190 **Developer Sources** added, it lists about 223 **Sources**, which is too many to scan by eye.

## Goal

A page that looks finished and lets people narrow the list down before picking **Sources** to add, for example "only Telegram channels".

## Wanted

- Filter by any column:
  - kind (Telegram, Repository, Website, Developer, Mixed)
  - name, as a text search
  - app, **Entry** and unverified counts, as a range or a minimum
- Sort by any column.
- Clear groups: the hand-made **Sources** first, then **Developer Sources**, then **Unclassified**.
- The checkbox list for BariStore's bulk import keeps working. A "select all shown" button picks what the filters leave.
- A filter state that can be shared as a link (`#kind=telegram`), if it is cheap.
- Keep the **Store** compatibility notes and the last update time.

## Constraints already in force

- **No npm dependencies** (AGENTS.md). Tailwind needs a build step or its CDN script, and its docs advise against the CDN script in production.
- The page loads nothing external. Its Content-Security-Policy is `default-src 'none'`, and `test/site.test.js` checks for external assets. A library would have to be copied into the repository and served from `site/`, or this rule changed on purpose.
- Every **Source** name is third-party text and must stay escaped.
- `index.json` already has everything the page needs (`slug`, `name`, `kind`, `url`, `apps`, `entries`, `unverified`). The page could read it at runtime, which would need `connect-src 'self'` in the CSP, or the build could keep writing the rows into the HTML.

## Open questions

1. Hand-written CSS and plain JavaScript (no new files, fits every rule), or a vendored library, such as a small table or filter library copied into `site/`?
2. Read `index.json` in the browser, or keep the rows in the HTML?
3. Should Developer Sources be collapsed by default?
4. Add more columns, for example the newest build date per **Source**? That would need a new field in `index.json`.

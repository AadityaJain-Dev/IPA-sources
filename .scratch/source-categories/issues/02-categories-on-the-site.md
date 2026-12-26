# 02: Genres and categories on the website

Status: needs-triage
Blocked by: 01, website-features/02 (app pages, where genres show)

Spec: [../spec.md](../spec.md)

Test-first.

The site is built from our own records (the facts store and the **Variants**), not from the **Source Files**. It shows the full App Store genre; the eight Store categories serve only as coarse filters.

- **Full genre per app**: the IPA's `genre`, then its first subgenre after ` › ` when there is one ("Photo & Video", "Games › Puzzle"). It is taken from the same build as the app's Store category in step 01. An app with no genre in any build shows none; the **Entry**'s own `category` is never shown as a genre.
- `index.json`: each **Source** gets:
  - `categories`: the number of published apps per Store category (all eight keys; an app without a `category` counts as `other`)
  - `genres`: the number of published apps per full genre, leaving out apps with no genre
- `index.html`:
  - a category filter beside the type filter, with AltStore's display names, kept in the URL hash. It shows **Sources** with at least one app in any chosen category; none chosen shows all.
  - each row shows the **Source**'s two largest full genres
- The eight values and their names come from the same table as step 01, so the filters and the Stores never disagree.
- The filter logic lives in `src/page/logic.js` and is tested there, like the existing filters. The page makes no request to another site and has nothing inline: its Content-Security-Policy stays as it is. Genre names are third-party strings and are escaped.
- Update `docs/design.md` (*Outputs on the `publish` branch*: the `index.json` fields and the `index.html` filters).

**Acceptance**

- `npm test` passes.
- A trial build's page shows full genres such as "Games › Puzzle" and filters by the eight categories.

## Comments

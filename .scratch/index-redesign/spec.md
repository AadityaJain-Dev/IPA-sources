# Index page redesign: filtering, trust levels and a more polished look

Status: ready-for-agent

Agreed with the maintainer on 2026-12-22. Today `site/index.html` is one plain table written by `renderIndexHTML` in `src/site.js`. It lists 33 **Sources** and will list about 223 once the **Developer Sources** are published, too many to scan by eye.

## Goal

A modern, light-theme page that a first-time visitor understands, and that lets them narrow the list before picking **Sources** to add.

## Page

### Words shown to visitors

A small definitions card sits above the table, in plain language:

| Label | Definition |
| --- | --- |
| Source | One place apps come from, such as a Telegram channel or a website. You can add each one on its own. |
| Apps | How many different apps the source has. A modded copy of an app counts separately. |
| Versions | Every download on offer, including older releases of an app. |
| Unverified | Downloads we haven't been able to open and look inside yet. 0 means all were checked. |
| Developer | A source holding one person's or team's own releases from GitHub. |
| Mixed | Downloads from file-sharing sites where we don't know who made them. |
| Trusted / Caution | The maintainer's own rating. Trusted is recommended; Caution says why next to the name. |

"Versions" replaces "Builds" (the count of **Entries**). The extra "mixed" tag beside **Unclassified** goes: the type column says it.

### Table

- Columns: select, icon and name, trust, type, apps, versions, unverified, source URL with copy button.
- Default order: **Trusted** first, then the rest, each by app count, highest first. **Unclassified** is always last.
- All **Sources** are visible by default, **Developer Sources** included.
- Click a column header to sort.
- **Trust Level** labels: Trusted green, Caution amber with its reason, Standard unlabelled.
- Unverified pill: 0 green, the highest count across all **Sources** red (fixed, not affected by filters), anything between amber. Apps and versions are plain numbers.

### Filtering

- Type buttons: Telegram, Repository, Website, Developer, Mixed.
- "Trusted only".
- "No unverified only".
- Minimum apps and minimum versions.
- Search over **Source** name and URL. A search without a `/` matches the **Source** name and the URL's file name only, because every URL starts the same; with a `/` it matches the whole URL. **Developers** credited on apps inside another **Source** are not searched.
- The filter state is kept in the URL hash, so a filtered view can be shared.
- "Select all" picks the rows shown. Rows hidden by a filter stay selected, and the count says how many are selected.

### Small additions

- A short introduction with three steps: find, tick and copy, paste into the **Store**.
- A floating "Copy list" button while something is selected and the list is out of view.
- "Reset filters", shown when a filter is set.
- A "Sort by" control on narrow screens, where there are no column headers.
- A favicon, served from `site/`.

### Kept

The bulk-import list, the **Store** compatibility notes, the **Developer Source** and **Unclassified** notes, and the last update time.

### Look

Light theme. Subtle hover and fade effects only, off under `prefers-reduced-motion`.

## Trust levels

- Three levels: `trusted`, `standard`, `caution`.
- Kept by hand in one file the maintainer edits (`trust.json` at the root, keyed by `slug`). A `caution` entry needs a one-line reason.
- A **Source** not listed is `standard`. New **Developer Sources** and **Unclassified** therefore start as `standard`.
- At the start every hand-picked **Source** in `sources.json` is listed as `trusted`. The maintainer reassigns levels later.
- Levels are never computed from data.
- A listed `slug` that no longer exists, or an unknown level, is reported or rejected rather than ignored silently.

## Icons

The page makes no request to another site.

- The 33 saved icons in `icons/` stay as they are.
- **Developer Source** avatars are downloaded from GitHub by the publish job, cached between runs and refreshed about weekly. A new **Developer Source** gets its avatar on its first run. When a download fails, the cached copy is used, or a generated initial tile.
- A **Developer Source**'s `iconURL` in its **Source File** points at the published copy.

## Build

- Tailwind CSS, compiled during the build and served from `site/`. No CDN script. Its packages are development dependencies, and the workflow installs them with `npm ci`.
- Plain JavaScript for filtering and sorting, no table library.
- Table rows stay written into the HTML, so the page works without a data request. `index.json` gains `trust`, the caution reason and the icon path.
- The Content-Security-Policy allows the page's own stylesheet and images (`'self'`) and nothing external.
- Every third-party string stays escaped.
- Update `.scratch/source-splitter/spec.md` and `README.md` in the same change (outputs, icons, `index.json` fields, the "no npm dependencies" statements).

# 03 The new index page

Status: resolved
Type: task
Blocked by: 01, 02

Spec: [../spec.md](../spec.md), "Page" and "Build".

## Do
- Redesign `renderIndexHTML` as specified, with Tailwind compiled during the build. Follow the dependency rule in `AGENTS.md`.
- The workflow installs packages with `npm ci` before testing and building.
- Update `README.md` and `.scratch/source-splitter/spec.md` (outputs, the "no npm dependencies" statements).

## Done when
- `npm test` passes.
- A page built from realistic data was opened in a browser: search, each filter, sorting, the URL hash, selection, copy and a narrow (phone) width work, with no console or CSP errors.

## Comments

The page is in `src/page/`, with Tailwind compiled during the build and `npm ci` in the workflow. The additions beyond the spec are now listed under "Small additions" there.

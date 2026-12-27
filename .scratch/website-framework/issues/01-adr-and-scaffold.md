# 01: ADR and Astro scaffold

On hold (2026-12-27): the website stays as it is until the IPA re-read and the move to the Backend are done; then it is redesigned. See roadmap decision 23.

Status: needs-triage
Blocked by: the website redesign (on hold)

Spec: [../spec.md](../spec.md)

- `docs/adr/0006-astro-and-svelte.md`: why a static site generator now, why Astro and Svelte, and why Vite+ waits. Use the next free number if 0006 is taken.
- An Astro project in `web/` (static output, Svelte and Tailwind integrations). Its dependencies go in the root `package.json`; `web/` holds only config and pages.
- `cli build` runs `astro build` as a child process, like Tailwind. Site data is written to a temporary folder outside `--out`. Until step 04 this runs only behind an option, off by default: Astro stays out of `build`.
- The Node build copies Astro's output into `<out>/site/` without touching `sources/` or `icons/`. Astro builds a placeholder page; the real index page stays as today until step 02.
- Dependencies: `astro`, `@astrojs/svelte`, `svelte`, and Tailwind's Vite plugin. No others without a reason in the ADR.

**Acceptance**

- `npm test` passes.
- A local build without the option is unchanged. With the option, it produces today's `site/` plus the placeholder page, with the same Source Files.
- The site-data folder is not inside `--out`.

## Comments

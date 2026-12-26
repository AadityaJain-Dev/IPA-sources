# 01: ADR and Astro scaffold

Status: ready-for-agent
Blocked by: nothing

Spec: [../spec.md](../spec.md)

- `docs/adr/0006-astro-and-svelte.md`: why a static site generator now, why Astro and Svelte, and why Vite+ waits. Use the next free number if 0006 is taken.
- An Astro project in `web/` (static output, Svelte and Tailwind integrations), and a root script that builds it.
- The Node build copies Astro's output into `<out>/site/` without touching `sources/` or `icons/`. Astro builds a placeholder page; the real index page stays as today until step 02.
- Dependencies: `astro`, `@astrojs/svelte`, `svelte`, and Tailwind's Vite plugin. No others without a reason in the ADR.

**Acceptance**

- `npm test` passes. A local build produces today's `site/` plus the placeholder page, with the same Source Files.

## Comments

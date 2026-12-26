# Website framework: Astro and Svelte

Status: needs-triage

Agreed with the maintainer on 2026-12-27. Part of the [roadmap](../roadmap.md). Vocabulary: [GLOSSARY.md](../../GLOSSARY.md).

## Goal

The site is about to grow from one index page to thousands of pages: app pages, tweak pages, developer pages and search (see [website-features](../website-features/spec.md)). Move it to a static site generator, **Astro**, with **Svelte** for the interactive parts, before those pages are built. The site stays fully static and keeps its strict security policy.

## What is true today

- One page, `site/index.html`, written by `src/page/` (`page.js`, `write.js`).
- Filters, sorting and the URL hash live in `logic.js`, shared by the browser (`client.js` → `app.js`) and the build. That is how the rows are written into the HTML.
- Tailwind compiles `page.css` into `site/styles.css`. Icons come from `lucide-static`.
- The Content-Security-Policy is `default-src 'none'` plus `'self'` for styles, scripts and images, set in a `<meta>` tag. Nothing is inline, and every third-party string is escaped.
- The behaviour is in `docs/design.md` *Outputs on the `publish` branch* (`index.html` list).

## Decisions (with reasons)

- **Astro for pages, Svelte for islands.**
  - Astro generates thousands of static pages from our JSON at build time and ships no JavaScript by default.
  - Svelte islands (filters, sorting, search) ship very little.
  - Both are well-known and maintained, which meets the dependency rule in `AGENTS.md`. The switch is recorded in an ADR, because it is the biggest dependency step so far.
- **Vite+ later.** It is MIT-licensed but still in beta. Astro already builds on Vite. Vite+ would add `vp` for lint, format and Vitest, and our tests use `node:test`. Revisit it at Vite+ 1.0; the maintainer may overrule this.
- **Where it lives.** An Astro project in `web/`, with its own `package.json` scripts run from the root.
- **Build order.**
  1. The Node build (`src/cli.js build`) writes the Source Files, `index.json` and icons as today, plus a **site data** folder the pages read (see [website-features](../website-features/spec.md) step 01).
  2. `astro build` writes its pages to a temporary folder.
  3. The build copies them into `site/` next to `sources/` and `icons/`.

  Astro never empties `site/`.
- **The security policy stays.** No inline scripts or styles (Astro is configured not to inline: `build.inlineStylesheets: 'never'`, scripts as files), no requests to other sites, and the same `<meta>` policy on every page. A test over the built HTML enforces it.
- **`logic.js` stays plain JavaScript** tested with `node:test`, imported by the Svelte island and by the pages.

## Non-goals

- No server and no backend. Astro runs in static output mode only.
- No new pages in this spec: they are [website-features](../website-features/spec.md). This spec ports the index page with the same behaviour.

## Risks

- **Worker static-asset limits.** Cloudflare caps the number of files per deployment (about 20,000 on the free plan when this was written; check the current number). Feature pages plus icons may reach 10–12k. [website-features](../website-features/spec.md) step 08 adds a build check.
- **Build time on Actions:** Astro builds thousands of pages in seconds to minutes, well inside the job limit.

## Rules this must keep

- Every third-party string is escaped (Astro escapes by default; never use `set:html` with third-party text).
- The index page keeps every behaviour listed in `docs/design.md`.
- `docs/design.md` is updated in the same change as each step.

## Steps

| # | Step | Blocked by | Status |
| --- | --- | --- | --- |
| 01 | [ADR and Astro scaffold](issues/01-adr-and-scaffold.md) | nothing | ready-for-agent |
| 02 | [Port the index page](issues/02-port-index-page.md) | 01 | ready-for-agent |
| 03 | [Security policy and output checks](issues/03-output-checks.md) | 01 | ready-for-agent |
| 04 | [Build the site with Astro in the workflow](issues/04-workflow.md) | 02, 03 | ready-for-agent |

**Parallel work:** after 01, steps 02 and 03 run side by side.

## Comments

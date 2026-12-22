# 07: Open websites to contributors

Status: needs-triage

Spec: [../spec.md](../spec.md), decision 14. Needs ticket 03 and the Website **Collector** ([website-scraping](../../website-scraping/spec.md)).

## What to build

- A website **Source** is a **Source** file plus an adapter, `src/collectors/websites/<slug>.js`, with fixture tests (`test/fixtures/websites/`). A contributor can send both in one pull request, or ask for one in an issue and wait for the maintainer.
- The guides explain the adapter contract (`collect(ctx)` and its helpers) by linking the website-scraping spec, and the extra rules from it: `robots.txt`, one request at a time per site, no logins, no running the site's JavaScript, no bot-check workarounds.
- `source:check` for websites runs the adapter once against the live site, within its page budget, and checks that every **Entry** has `sourceSlug`.
- An adapter is code that runs in the publish workflow with write access. The PR template and the guides say the maintainer reviews every adapter line by line, and an adapter may only use the helpers in `ctx` (no `fetch` of its own, no `child_process`, no file system).

## Acceptance

- One Tier 1 site from the website-scraping spec added by an outside-style pull request passes the check and the tests.

## Comments

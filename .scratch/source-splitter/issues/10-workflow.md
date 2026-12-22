# 10 GitHub Actions workflow

Status: resolved
Type: task
Blocked by: none (tickets 01–09 are done; see git history)

Spec: "Workflow".

## Do
- `.github/workflows/publish.yml`: daily 03:00 UTC + `workflow_dispatch`; `contents: write`; concurrency group; Node 22; `npm test`; check out/create `publish`; build; upload `repo.json` + report artifacts (14 days); commit and push if changed; report in step summary incl. repository size.

## Done when
- Workflow passes `actionlint`-style review; first manual run on GitHub succeeds (needs the user to merge and trigger).

## Comments

- Workflow written (`.github/workflows/publish.yml`); actionlint was not available locally, reviewed by hand. Left for a human: merge to `main`, run `npm run seed` and `npm run seed:upload`, set GitHub Pages to serve the `publish` branch root, then trigger the workflow once by hand.
- 2026-12-22: seed finished and uploaded (18,215 records on `publish`); a local trial build on those results wrote 33 Source Files with no validation drops; the PR is merged. Left: GitHub Pages setting and the first manual run. Close this ticket once that run succeeds and the index page loads.
- 2026-12-22: the PR was merged and the first workflow run published the Sources. Hosting moved from GitHub Pages to Cloudflare Pages at `ipa-sources.aadityajain.dev` (site in `site/` on `publish`). Left: set up the Cloudflare Pages project and domain (README, "Setting up Cloudflare Pages"), run the workflow once more so `site/` exists, and check the index page loads. Then close this ticket.
- 2026-12-22: the workflow ran after the move, so `publish` now has `site/`. The Cloudflare project was created as a Worker, not Pages, so hosting is now a static-assets Worker built by Workers Builds from `publish`, configured by `deploy/wrangler.jsonc`. Left: point the Worker's production branch at `publish`, run the workflow once so the file lands on `publish`, add the custom domain, and check the index page loads.
- 2026-12-22: done. The Worker deploys from `publish`, and `https://ipa-sources.aadityajain.dev` serves the index page and all 33 Source Files, each with a `sourceURL` on that domain. `_state/` and `wrangler.jsonc` return 404, so only `site/` is public. The old site files at the root of `publish` are gone. Closing this ticket.

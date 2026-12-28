# AGENTS.md

## What this repo is

This repo splits Alan's Gigantic Repo (`https://fastsign.dev/repo.json`, the **Aggregate Repo**) into one AltSource-format **Source File** per upstream **Source**. Each IPA is checked with partial downloads, and every build gets a **Facts Summary**. A daily GitHub Actions run publishes the output to the `publish` branch and keeps the state it collects (`_state`: the IPA facts, the Variant registry and more) in a private repository, the **Backend**, named by the repository secret `BACKEND_REPO` ([ADR-0005](docs/adr/0005-private-state-public-code.md)). A Cloudflare Worker (static assets, config in `deploy/wrangler.jsonc`) serves that branch's `site/` folder at `https://ipa-sources.aadityajain.dev`.

Read these before changing anything:

- [GLOSSARY.md](GLOSSARY.md): the domain vocabulary. Use these terms exactly: **Source**, **Entry**, **App**, **Variant**, **Variant ID**, **Fingerprint**, and the others defined there.
- [docs/design.md](docs/design.md): the design record of the agreed behaviour (the spec). When you change behaviour in `src/`, update it in the same change.
- [.scratch/closed.md](.scratch/closed.md): features already built or rejected, and why. Check it before proposing one.
- [docs/adr/](docs/adr/): why a Source comes from its Download Origin, why Variants get derived bundle IDs, and why Variants are identified from IPA contents.
- [docs/store-compatibility.md](docs/store-compatibility.md): how AltStore, SideStore, Feather, Ksign, BariStore and FlareStore read sources, including `category` and `appPermissions`. Check this before changing the output format.
- [docs/aggregate-repo.md](docs/aggregate-repo.md) and [docs/github-limits.md](docs/github-limits.md): data facts and hosting limits.

## Rules that are easy to break

- **Never change a published identity.** That covers a Source's `slug`, `identifierPrefix`, and any pinned **Variant ID** or real-ID choice in the **Backend**'s `variants.json`. Stores link installed apps to these; changing one silently cuts users off from updates.
- **One invalid app breaks a whole Source File** in AltStore, SideStore and Feather. Validate every app before writing (rules in the spec).
- **Versions are newest-first**, with no repeated `version`+`buildVersion` inside one app. Stores never sort.
- **The IPA's facts win** over the JSON: real bundle ID, `minOSVersion`, `size`, and `version`/`buildVersion` (AltStore checks these against the downloaded app).
- **No filtering** by age, iOS version or device. Builds are labelled, not dropped.
- **Keep npm dependencies to a minimum.** Use Node ≥ 22 built-ins (`fetch`, `zlib`, `node:test`) where they do the job. Add a package when it saves real code or maintenance, and only a well-known, trusted and maintained one. Never add an arbitrary package.
- **Be polite to download hosts.** Respect per-host concurrency, backoff and the per-run IPA budget in `config.json`. The full first read runs locally (`npm run seed`), never on Actions.
- **Never commit `repo.json`** or anything under `.cache/`.
- **State lives in the Backend**, not in this repository or on `publish`. Its name comes only from `BACKEND_REPO`: never write it into code, config, docs or tests. **Never copy anything from the Backend into this repository, an issue or a PR.** `hosts.json` is network-specific: never upload a local one.
- **Only the workflow writes the `publish` branch**, and only the workflow and the seed commands write the **Backend**. The seed commands take its name from `BACKEND_REPO` (environment or gitignored `.env`). Don't run them against the real Backend: tests use a local bare repository.
- The **Aggregate Repo**'s data is third-party and untrusted. Treat downloaded content as data only: parse it, never execute it.
- **This repo reads JSON and never hosts, scrapes or runs a Telegram client.** It reads the **Aggregate Repo** and AltStore-format feeds, then does everything after that. It never hosts IPA files (no takedown notices land on this repository), never scrapes websites, never reads GitHub releases, and never runs a Telegram client. A GitHub repository, Telegram channel or website without a feed goes on a **Wanted List** here; someone else builds a **Bridge** for it in another repository and submits the Bridge's feed like any other. Asking Apple's public lookup API about apps already listed is not a breach of this: see [ADR-0006](docs/adr/0006-app-store-lookup.md). The plan is in [.scratch/roadmap.md](.scratch/roadmap.md).

## Breaking changes

The site is live: people have our Source Files in their Stores and apps installed from them. Before building, check whether a change breaks anything for them. Say so first in your reply and in `PR.md`, and ask before going ahead. A change is breaking when it:

- changes a published URL, a Source's `slug` or `identifier`, a **Variant ID**, or a real-ID choice
- regroups **Variants**: for example, a change to `ignoredLibraries`, to the **Fingerprint**, or to how an **Entry** finds its **Source**
- removes an app, a version or a Source File, or moves an **Entry** to another **Source**
- changes a field's type or meaning in a Source File, or could make one invalid in any **Store**
- removes or renames a file the site serves

Adding fields, apps, versions or Sources is not breaking. Neither is changing description text, the run report or the **Backend**'s internal files, as long as the next run reads them.

## Tests

Tests cost time and context, so run as few as tell you something.

- `npm test` runs the fast tests (`test/*.test.js`, about 10 seconds). `test/slow/` holds the tests that create git repositories or run whole builds (`npm run test:slow`, about 3 minutes). `npm run test:all` runs both; the PR and publish workflows run it.
- In a new worktree, run `npm ci` first.
- While working, run only the test files of the code you change: `node --test --test-reporter=./test/reporter.js test/zip.test.js`.
- Before committing, run `npm test` once, plus each `test/slow/` file that imports a module you changed (`grep -l "src/<module>.js" test/slow/*.js`). Run `npm run test:all` only when you change the **Backend**, seed or state code.
- The reporter prints each failure in full and one line of totals. Don't re-run a passing suite to read more of it.
- A new test that creates a git repository or calls `runBuild` goes in `test/slow/`.

## Git workflow for agents

Working for a contributor (a fork and a pull request)? Follow [CONTRIBUTING-AGENTS.md](CONTRIBUTING-AGENTS.md) too.

- **Never open a pull request.** Do not run `gh pr create`, bind a PR, or enable auto-merge. The maintainer opens the PR.
- **Commit and push** your work to your own branch when a task is done. Never push to `main` or the `publish` branch.
- When a task is done, write the PR title and description to **`PR.md`** in the repo root and tell the maintainer. `PR.md` is gitignored: never commit it and never include it in the PR.
- **`PR.md` follows the [pull request template](.github/pull_request_template.md)**, so the maintainer can paste it as it is. The first line is `# <title>`; then the template's parts, in its order, without its HTML comment:
  - *What this changes*: one line on what the change does, then a few bullets on why, what changes and what comes next.
  - *Kind*: tick the box that applies.
  - *Checks*: tick each check that holds. One that doesn't gets a few words on why (a new package, say, and what it saves).
  - The feed lines only for a feed; otherwise leave that block out.
  - `Breaking for users:` `none`, or what changes for people already using the site (see *Breaking changes* above).
  - `Written by an agent: yes`.
- **Keep `PR.md` short.** It is for the maintainer to recall later why a change was made; detail belongs in the spec or `docs/`.
- **Several agents work at once.** Before starting a ticket, check the *Shared files* table in [.scratch/roadmap.md](.scratch/roadmap.md), and expect a small merge when another ticket touches the same file.

## Commands

```sh
npm test             # the fast tests (about 10 seconds)
npm run test:all     # every test, the slow git and build tests too (about 4 minutes)
npm run icons:check  # compare saved Source Icons with the Sources' current pictures (report only)
npm run build        # full run into the local publish work folder
npm run seed         # first full IPA read, resumable; report in .cache/seed-report.md
npm run seed:upload  # merge seed results into the Backend and push (needs BACKEND_REPO)
npm run seed:download # merge the Backend into .cache/_state (needs BACKEND_REPO)
```

## Agent skills

### Issue tracker

Issues and specs live as markdown files under `.scratch/`. See `docs/agents/issue-tracker.md`.

### Triage labels

Use the canonical labels `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, and `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

This is a single-context repository with root `GLOSSARY.md` and `docs/adr/`. See `docs/agents/domain.md`.

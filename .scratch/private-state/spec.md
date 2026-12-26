# Private state: keep `_state` in a private repository

Status: needs-triage

Agreed with the maintainer on 2026-12-27. Part of the [roadmap](../roadmap.md). Vocabulary: [GLOSSARY.md](../../GLOSSARY.md).

## Goal

The code stays public, so people can see what the site does and trust it. The internal data that took hours to collect, and will grow with the [IPA re-read](../ipa-reread/spec.md), moves to the private repository `AadityaJain-Dev/IPA-sources-data`. The internal data is the facts store, the **Variant** registry, avatars and every pass store. The public `publish` branch keeps only what the site serves.

## What is true today

- `_state/` lives on the public `publish` branch, next to `site/`. Anyone who clones the repository gets all of it: `ipa-facts.jsonl`, `variants.json`, `avatars/`.
- Only `site/` is deployed (the Worker's `assets.directory`), so `_state/` is public through git, not through the website.
- `npm run seed:upload` and `seed:download` move the facts store to and from `publish/_state` with git (`src/seed-upload.js`).
- The daily build prunes a facts record 30 days after its IPA leaves the **Aggregate Repo**, to keep the public branch small.
- The repository is GPLv3. Running a copy as a website is not distribution, so a copycat site owes nothing back. Making the code private was considered and rejected, because trust matters more.

## Decisions (with reasons)

- **Where.** The private GitHub repository `IPA-sources-data`, branch `main`. Its root holds what `_state/` holds today, plus the new stores from the re-read and the [entry-archive](../entry-archive/spec.md). A private repository was chosen over Cloudflare R2, although R2 would be free at this size:
  - git history is the backup, and `variants.json` must never be lost
  - `seed:upload` and `seed:download` already use git
  - sorted files keep daily diffs small

  R2 stays an option for large binaries (icons) later.
- **Access.**
  - The daily workflow uses the repository secret `DATA_REPO_TOKEN`: a fine-grained token limited to `IPA-sources-data`, with *Contents: Read and write*. Secrets never reach workflows run from forks' pull requests.
  - Local seed commands use the maintainer's own git login.
  - When the token is missing or expired, the run stops with that message before building anything.
- **Order of writes.** The workflow pushes the data repository **first** and publishes `site/` only after that push succeeded. Otherwise a run could publish new **Variant IDs** that the registry never saved, and the next run would choose different ones: a published-identity break.
- **Concurrent writers.** The daily run and a local `seed:upload` can both write. Each writer fetches, merges by record and pushes, retrying a few times:
  - the facts store: `pickRecord`
  - `variants.json`: union by key, and an existing pin always wins
  - pass stores: union by key, newer wins
- **The `publish` branch** keeps `site/` and `wrangler.jsonc` only. The first run after the switch deletes `_state/` from it.
- **Nothing raw in public outputs.** The step summary and the run artifact keep counts, URLs and names as today. They never contain `_state` records, checksums, `appStore` fields or tweak-file strings.
- **Keep instead of prune.** With storage private, a facts record whose IPA left every input moves to `ipa-facts-archive.jsonl` after 30 days instead of being deleted. Stats over time, "first seen" dates and tweak trends need that history. The live facts store stays small, as today.
- **Old public history** (past `_state` in `publish`'s history and in existing clones) can't be recalled. Rewriting `publish` from scratch with only `site/` removes it from GitHub going forward. That is the maintainer's decision (step 08). The [IPA re-read](../ipa-reread/spec.md) runs only after the switch (its step 17 waits on step 04), so the richest data is never public.

## Non-goals

- The code repository stays public. No backend: the site stays static (see [website-framework](../website-framework/spec.md)).
- No change to what Source Files contain.

## Risks

- **Token expiry** stops the daily run. Mitigation: the run fails with a clear message, and the maintainer sets a renewal reminder (or switches to a deploy key, which never expires).
- **A lost registry** would change published **Variant IDs**. Mitigation: git history in the data repository, plus the order of writes above.
- **Repository size.** Private repositories have the same size guidance (ideally under 1 GB). The facts store is about 10 MB today. Icons are the big unknown ([ipa-reread](../ipa-reread/spec.md) step 02 measures them).

## Rules this must keep

- Never change a published identity.
- `hosts.json` is never uploaded anywhere (it depends on the network).
- Only the workflow and the seed commands write the data repository. Only the workflow writes `publish`.
- `docs/design.md` (*Outputs*, *Local seed run*, *Workflow*), `AGENTS.md` and `docs/github-limits.md` are updated in the steps that change them.

## Steps

| # | Step | Blocked by | Status |
| --- | --- | --- | --- |
| 01 | [ADR and docs](issues/01-adr-and-docs.md) | nothing | ready-for-agent |
| 02 | [A `--state` folder for every command](issues/02-state-folder-option.md) | nothing | ready-for-agent |
| 03 | [Data repository sync module](issues/03-data-repo-sync.md) | nothing | ready-for-agent |
| 04 | [Switch the workflow to the data repository](issues/04-workflow-switch.md) | 02, 03, 06 | ready-for-agent |
| 05 | [Seed commands use the data repository](issues/05-seed-commands.md) | 02, 03 | ready-for-agent |
| 06 | [Copy today's `_state` into the data repository](issues/06-migrate-state.md) | 03 | ready-for-human |
| 07 | [Archive old facts records instead of deleting them](issues/07-archive-instead-of-prune.md) | nothing | ready-for-agent |
| 08 | [Decide: rewrite `publish` history without `_state`](issues/08-rewrite-publish-history.md) | 04 | ready-for-human |

**Parallel work:**
- 01, 02, 03 and 07 can start at once (02 touches `src/cli.js`; see the roadmap's shared-files table).
- 06 is done by the maintainer right before 04 merges, so nothing written in between is lost.
- 05 can go beside 04.

## Comments

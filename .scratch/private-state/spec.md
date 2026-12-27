# Private state: keep `_state` in the Backend

Status: ready-for-agent

Agreed with the maintainer on 2026-12-27 and triaged the same day. Part of the [roadmap](../roadmap.md); its *Triage decisions* win over this spec. Vocabulary: [GLOSSARY.md](../../GLOSSARY.md).

## Goal

The code stays public, so people can see what the site does and trust it. The internal data that took hours to collect, and will grow with the [IPA re-read](../ipa-reread/spec.md), moves to a private GitHub repository, called the **Backend** in docs. The internal data is the facts store, the **Variant** registry, `hosts.json`, avatars and every pass store. The public `publish` branch keeps only what the site serves.

## What is true today

- `_state/` lives on the public `publish` branch, next to `site/`. Anyone who clones the repository gets all of it: `ipa-facts.jsonl`, `variants.json`, `avatars/`, `hosts.json`.
- Only `site/` is deployed (the Worker's `assets.directory`), so `_state/` is public through git, not through the website.
- `npm run seed:upload` and `seed:download` move **only the facts store** to and from `publish/_state` with git (`src/seed-upload.js`). The seed never writes `variants.json`.
- The daily build prunes a facts record 30 days after its IPA leaves the **Aggregate Repo**, to keep the public branch small.
- The facts store is 8.13 MB (2026-12-27).
- The repository is GPLv3. Running a copy as a website is not distribution, so a copycat site owes nothing back. Making the code private was considered and rejected, because trust matters more.

## Decisions (with reasons)

- **Where.** A private GitHub repository, branch `main`. Its name (`owner/name`) is the repository secret `BACKEND_REPO` (a secret, so Actions masks the name in public logs), and is **never written into code, config or docs** (roadmap decision 9). Its root holds what `_state/` holds today, plus the new stores from the re-read and the [entry-archive](../entry-archive/spec.md), plus `bridges.json` (below). A private repository was chosen over Cloudflare R2, although R2 would be free at this size:
  - git history is the backup, and `variants.json` must never be lost
  - `seed:upload` and `seed:download` already use git
  - sorted files keep daily diffs small

  R2 stays an option for large binaries (icons) later.
- **Access.**
  - The daily workflow uses the repository secret `BACKEND_TOKEN`: a fine-grained token limited to the **Backend**, with *Contents: Read and write*. Secrets and variables never reach workflows run from forks' pull requests.
  - Local seed commands use the maintainer's own git login, and read `BACKEND_REPO` from the environment (a gitignored `.env` is fine).
  - When the token or the variable is missing, or the checkout fails, the run stops with that message before building anything.
- **The state files are one list.** One exported list (built by step 03) names every state file, with its merge rule and whether the seed commands move it (roadmap decision 11). `pushState`, `seed:upload` and `seed:download` all read it. Each later step that adds a store adds it to the list:

  | File | Written by | Merge rule on a rejected push | Seed moves it |
  | --- | --- | --- | --- |
  | `ipa-facts.jsonl` | build, seed | by record, `pickRecord` | yes |
  | `variants.json` | build | union by key; an existing pin always wins | no |
  | `hosts.json` | build (Actions) | ours wins | never |
  | `avatars/` | build (Actions) | ours wins | never |
  | `bridges.json` | the maintainer, by hand | theirs wins (the build never writes it) | download only, so a local seed reads private feeds; never uploaded |
  | pass stores ([ipa-reread/12](../ipa-reread/issues/12-pass-runner.md)) | build, seed | union by key, newer `checkedAt` wins | yes |
  | `ipa-facts-archive.jsonl` (step 07) | build | by record, `pickRecord` | yes |
  | `entries.jsonl` ([entry-archive/03](../entry-archive/issues/03-archive-seed-commands.md)) | build | as that spec says | yes |

  "Ours wins" means the writer that is pushing keeps its copy. `hosts.json` and avatars describe the network Actions runs on, so a local seed never uploads or downloads them (roadmap decision 10).
- **`bridges.json`** maps a **Source** slug to the URL of a feed shared privately (roadmap decision 2). The maintainer edits it in the **Backend**. The build reads it ([feed-collector/04](../feed-collector/issues/04-private-feeds.md)). Its URLs are never logged, never in the run report or artifact, and never copied to `publish`.
- **Order of writes.** The workflow pushes the **Backend** **first** and publishes `site/` only after that push succeeded. Otherwise a run could publish new **Variant IDs** that the registry never saved, and the next run would choose different ones: a published-identity break.
- **More than one writer.** The daily run writes every file. A local `seed:upload` writes the files the seed moves (today only the facts store). Two writers rarely overlap, but when a push is rejected the writer fetches, merges each file by its rule and retries a few times.
- **A missing registry stops the build.** A build refuses to run when its state folder has no `variants.json` but the output already has a `site/index.json`. That catches an empty or wrong **Backend** before it re-chooses every **Variant ID**.
- **The `publish` branch** keeps `site/` and `wrangler.jsonc` only. The first run after the switch deletes `_state/` from it.
- **Nothing raw in public outputs.** The step summary and the run artifact keep counts, URLs and names as today. They never contain `_state` records, checksums, `appStore` fields, tweak-file strings or `bridges.json` URLs.
- **Keep instead of prune.** With storage private, a facts record that no published **Entry** points to moves to `ipa-facts-archive.jsonl` after 30 days instead of being deleted. Published **Entries** are those of the **Aggregate Repo**, the **Entry** archive and the feeds (roadmap decision 15). Stats over time, "first seen" dates and tweak trends need that history. The live facts store stays small, as today.
- **Filling the Backend.** The maintainer copies all of `_state` from `publish` into the **Backend** first (`git archive origin/publish _state`, no helper script), so **Variant IDs** and real-ID choices carry over exactly. The re-read runs only after that (roadmap decision 13).
- **Old public history** (past `_state` in `publish`'s history and in existing clones) can't be recalled. Rewriting `publish` from scratch with only `site/` removes it from GitHub going forward. That is the maintainer's decision (step 08). The [IPA re-read](../ipa-reread/spec.md) runs only after the switch (its step 17 waits on step 04), so the richest data is never public.

## Non-goals

- The code repository stays public. The site stays static.
- No change to what Source Files contain.

## Risks

- **Token expiry** stops the daily run. Mitigation: the run fails with a clear message, and the maintainer sets a renewal reminder (or switches to a deploy key, which never expires).
- **A lost registry** would change published **Variant IDs**. Mitigation: git history in the **Backend**, the order of writes, and the build's refusal to run without `variants.json`.
- **Repository size.** Private repositories have the same size guidance (ideally under 1 GB). The facts store is 8.13 MB today. Icons are the big unknown ([ipa-reread](../ipa-reread/spec.md) step 02 measures them).

## Rules this must keep

- Never change a published identity.
- The **Backend**'s name is never written into code, config or docs. It comes from `BACKEND_REPO`.
- `hosts.json` and avatars never leave Actions; a local `hosts.json` is never uploaded.
- Only the workflow and the seed commands write the **Backend**. Only the workflow writes `publish`.
- Docs describe the **Backend** only once it is in use (step 04, roadmap decision 12). The ADR can land first.
- `docs/design.md` (*Outputs*, *Local seed run*, *Workflow*, *Commands*), `AGENTS.md` and `docs/github-limits.md` are updated in the steps that change them.

## Steps

| # | Step | Blocked by | Status |
| --- | --- | --- | --- |
| 01 | [ADR](issues/01-adr-and-docs.md) | nothing | ready-for-agent |
| 02 | [A `--state` folder for every command](issues/02-state-folder-option.md) | nothing | ready-for-agent |
| 03 | [The state-file list and the Backend sync module](issues/03-data-repo-sync.md) | nothing | ready-for-agent |
| 04 | [Switch the workflow to the Backend](issues/04-workflow-switch.md) | 02, 03 (merges only after 06) | ready-for-agent |
| 05 | [Seed commands use the Backend](issues/05-seed-commands.md) | 02, 03 | ready-for-agent |
| 06 | [Fill the Backend from `publish`, then merge 04](issues/06-migrate-state.md) | 04 approved, not merged | ready-for-human |
| 07 | [Archive old facts records instead of deleting them](issues/07-archive-instead-of-prune.md) | 03, 04 | ready-for-agent |
| 08 | [Decide: rewrite `publish` history without `_state`](issues/08-rewrite-publish-history.md) | 04 | ready-for-human |

**Parallel work:**
- 01, 02 and 03 can start at once (02 and 03 both touch `src/cli.js`; see the roadmap's shared-files table).
- [ipa-reread/02](../ipa-reread/issues/02-sample-ipa-contents.md) reads `publish/_state`, so it runs before 04 merges.
- 06 is the maintainer's merge gate for 04: once 04 is approved, the maintainer fills the **Backend**, merges 04 and runs it by hand, so nothing written in between is lost.
- 05 can go beside 04, and lands before [entry-archive/03](../entry-archive/issues/03-archive-seed-commands.md).
- 07 waits for 04, so `ipa-facts-archive.jsonl` never lands on the public branch.

## Comments

> *This was generated by AI during triage.*

- The private repository is the **Backend**, named only by the secret `BACKEND_REPO`; the token is `BACKEND_TOKEN`. It also holds `bridges.json` (decisions 2, 9).
- `hosts.json` and avatars live in the **Backend** with "ours wins"; the seed never moves them (decision 10). One state-file list with merge rules, from step 03 (decision 11).
- 01 is the ADR only; `AGENTS.md` and `docs/github-limits.md` move to 04 (decision 12). 06 copies all of `_state` with `git archive` and is the merge gate for 04 (decision 13).
- 07 archives only records no published **Entry** points to, and waits for 04 (decision 15).
- Toned down the "concurrent writers" claim: the seed uploads only the facts store today and never writes `variants.json`.

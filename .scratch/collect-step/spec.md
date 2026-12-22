# Collect step: read Upstreams as well as the Aggregate Repo

Status: needs-triage

Written 2026-12-22 (from the section "How it plugs into the pipeline" that own-collection, direct-sources and website-scraping each repeated, and from contributed-sources). Part of the [roadmap](../roadmap.md). Vocabulary: [GLOSSARY.md](../../GLOSSARY.md), plus **Upstream**, **Collector** and **Bridge** as the roadmap defines them.

## Goal

The pipeline gets a first step, *Collect*, that runs one or more **Collectors** and merges their **Entries** before *Classify*. This spec builds the frame and turns the **Aggregate Repo** fetch into the first **Collector**. The feed and GitHub **Collectors** plug into it later.

## What is true today

- *Fetch* reads `https://fastsign.dev/repo.json`, the only input. *Classify* puts each **Entry** in a **Source** by its **Download Origin** (ADR-0001).
- ADR-0001 rejected "fetch the 60 upstream feeds directly" (too many fetches and formats) and, in its 2026-12-22 update, "find which feed listed each **Entry**" (too much machinery for 1.7% of **Entries**).

## Decisions

- **Reading upstreams directly is now wanted**, for three reasons ADR-0001 could not weigh: the **Aggregate Repo** is a single point of failure behind Cloudflare; it misses apps (17 on GitHub, 9 in feeds it reads); and contributors must be able to add **Sources** it does not carry. ADR-0004 records this.
- **Attribution stays by Download Origin.** A **Collector** never makes an **Entry** belong to the **Upstream** that listed it, so no app moves between **Sources** (the second rejected option stays rejected).
- **`sourceSlug` only where the link cannot show the origin**: Bridges (re-hosted Telegram files, mirrored websites). There, the **Upstream** names its **Source**.
- **Upstreams are declared apart from Sources.** A **Source** says *who* published a build (its `match` rules); an **Upstream** says *where we read* builds. One feed can carry builds of many **Sources**, and one **Source** can be read from several **Upstreams**.

## Design

### Upstream files

`upstreams/<id>.json` on `main`, one per **Upstream**. The file name equals `id` (lowercase letters, digits, single dashes).

| Field | Kinds | Meaning |
| --- | --- | --- |
| `id` | all | permanent, like a slug |
| `kind` | all | `feed`, `github`, `telegram` or `website` |
| `name` | all | for people: the report, the index page's requested list |
| `link` | all | where a person can see it (the feed URL, `https://github.com/<owner>/<repo>`, `https://t.me/<handle>`, the site) |
| `feed` | `feed` | the feed's final HTTPS URL (after redirects) |
| `repo`, `shape`, `path`, `assets` | `github` | defined in [github-collector](../github-collector/spec.md) |
| `handle` | `telegram` | the channel's handle |
| `bridge` | `telegram`, `website` | optional: the HTTPS URL of a **Bridge** feed that mirrors it |
| `sourceSlug` | `telegram`, `website` | required: the **Source** its **Entries** belong to |
| `added` | all | the date it was added |

- `sourceSlug` is refused on `feed` and `github` **Upstreams**: their **Entries** go where their **Download Origin** says.
- A `telegram` or `website` **Upstream** without an approved `bridge` is recorded and never read. [contributing](../contributing/spec.md) shows it as requested.
- The same `feed`, `repo`, `handle` or `bridge` in two files is a config error.

### Collectors

- A **Collector** has a `kind` and a function `collect(upstreams, ctx)` that returns, per **Upstream**, either `{ entries }` or `{ error }`. `ctx` gives the polite HTTP helpers that IPA inspection already uses (per-host concurrency, backoff, `hosts.json`, the `ipa-sources-bot` User-Agent, size and time limits).
- An **Entry** has the **Aggregate Repo**'s shape: AltStore app fields with exactly one item in `versions[]` and a `downloadURL`, optionally `sourceSlug`.
- The **Aggregate Repo** is a **Collector** with one built-in **Upstream** (`aggregateURL` in `config.json`), not an `upstreams/` file.
- `config.json` gets `collectors`: which **Collectors** run (`["aggregate"]` until the others exist).

### Collect

1. Run every enabled **Collector**.
2. **Merge** by download URL: two **Entries** with the same URL are one; a direct **Collector**'s copy wins over the **Aggregate Repo**'s, so its `sourceSlug` and fresher fields apply.
3. Add the result to the archive ([entry-archive](../entry-archive/spec.md)).
4. *Classify* checks `sourceSlug` first, then the **Download Origin** rules as today.

Builds of one app with different URLs but the same `version`+`buildVersion` (AppTesters gives different URLs than the **Aggregate Repo**) are already reduced to one by `orderBuilds` inside each **App**.

### Failures, per Upstream

- **One failing Upstream never stops the run.** Its **Entries** stay published from the archive. The report lists it with its error and the date of its last good read.
- The `minEntryRatio` check applies per **Upstream** (against its previous count, kept in `_state/upstreams.json` with the last good read date) and to the **Aggregate Repo** as today. A shrunken **Upstream** counts as failed for that run: its **Entries** are not refreshed, and nothing is lost because of the archive.
- Only the **Aggregate Repo**'s failure stops publishing, as today, until [leave-aggregate-repo](../leave-aggregate-repo/spec.md) changes that.

## Non-goals

- No reader for any kind yet: [feed-collector](../feed-collector/spec.md) and [github-collector](../github-collector/spec.md).
- No change to **Source Files**, IPA inspection or **Variants**.
- No Telegram client and no scraping, ever (the roadmap's boundary).

## Rules this must keep

- Never change a published identity. Turning the **Aggregate Repo** into a **Collector** must not change the output.
- Treat everything collected as untrusted data.

## Steps

| # | Step | Blocked by | Status |
| --- | --- | --- | --- |
| 01 | [ADR-0004 and the new terms](issues/01-adr-and-glossary.md) | nothing | ready-for-agent |
| 02 | [Load and check upstreams/](issues/02-upstream-files.md) | per-source-files/02 | ready-for-agent |
| 03 | [The Aggregate Repo as the first Collector](issues/03-aggregate-collector.md) | 02, entry-archive/02 | ready-for-agent |
| 04 | [Merge by URL and classify by sourceSlug](issues/04-merge-and-source-slug.md) | 03 | ready-for-agent |
| 05 | [Per-Upstream failures and sanity check](issues/05-per-upstream-failures.md) | 04 | ready-for-agent |

# Collect step: read feeds as well as the Aggregate Repo

Status: ready-for-agent

Written 2026-12-22 (from the section "How it plugs into the pipeline" that own-collection, direct-sources and website-scraping each repeated, and from contributed-sources). Rewritten after triage on 2026-12-27. Part of the [roadmap](../roadmap.md); its *Triage decisions* win over this spec. Vocabulary: [GLOSSARY.md](../../GLOSSARY.md), plus **Upstream**, **Collector**, **Bridge**, **Wanted List** and **Backend** as the roadmap defines them.

## Goal

The pipeline gets a first step, *Collect*. It runs the **Collectors**, merges their **Entries** by **Facts key**, and hands them to the archive and then to *Classify*. This spec builds that frame, `feeds.json`, the slug rules and a polite fetcher, and turns the **Aggregate Repo** fetch into the first **Collector**. The feed **Collector** plugs in later ([feed-collector](../feed-collector/spec.md)).

## What is true today

- *Fetch* reads `https://fastsign.dev/repo.json` (about 25 MB), the only input. *Classify* puts each **Entry** in a **Source** by its **Download Origin** (ADR-0001).
- ADR-0001 rejected "fetch the 60 upstream feeds directly" (too many fetches and formats) and, in its 2026-12-22 update, "find which feed listed each **Entry**" (too much machinery for 1.7% of **Entries**).
- `runSeed` reads only the **Aggregate Repo** (`src/pipeline.js`, `runSeed`). Inspection and `markAndPrune` use only `ipaURLs(aggregate.apps)`.
- There is no reusable polite fetcher. Per-host concurrency, delay, backoff and unreachable hosts live inside `inspect()` (`src/inspector.js`). `limitedFetch` (`src/limited-fetch.js`) limits redirects and size, but has no backoff.
- `config.js` validates no `collectors` or `input` key.
- `sources.json` stays one file (roadmap decision 24): the maintainer's list for the **Aggregate Repo**. **Sources** are written to `index.json` in its order, then **Developer Sources** by name, then **Unclassified**.

## Decisions

- **This repository reads only JSON** (roadmap decisions 1, 4, 5, 6): the **Aggregate Repo** and AltStore-format feeds. Contributors submit a feed; scraping, hosting and keeping it working is the feed owner's job. A GitHub project that publishes its own source JSON is an ordinary feed. GitHub releases, Telegram channels and websites go on a **Wanted List**, and a **Bridge** built elsewhere becomes an ordinary feed once listed. ADR-0004 records this.
- **Why read feeds at all**, which ADR-0001 could not weigh: the **Aggregate Repo** is a single point of failure behind Cloudflare; it misses apps (17 on GitHub, 9 in feeds it reads); and contributors must be able to add **Sources** it does not carry.
- **There are two Collectors**: the **Aggregate Repo** and feeds. No `collectors` setting: the feed **Collector** reads whatever `feeds.json` lists, which is nothing until a feed is added. leave-aggregate-repo adds the one setting, `input`, that decides how the **Aggregate Repo** is used.
- **Attribution.** *Classify* checks, in order:
  1. the **Download Origin** rules of `sources.json`, as today, so no published **Entry** of a named **Source** ever moves
  2. a **Developer Source** for GitHub releases, as today, wherever the **Entry** was first seen (roadmap decision 33)
  3. the **Entry**'s `sourceSlug`: the slug of the feed that listed it when it was first archived
  4. **Unclassified**

  `sourceSlug` is set once, when an **Entry** is first archived, and never changes. An **Entry** first seen through the **Aggregate Repo** has none, so it never moves to a feed's **Source** later. This lets a **Bridge** (whose links point at its own host) and a new feed fill their own **Source**, and it is why ADR-0001's second rejected option is reopened only for **Entries** no named **Source** claims.
- **Merge by Facts key**, never by raw URL: the fastsign token in `/d/<token>/` changes about daily (roadmap decision 14).
- **Source order** (decision 16): named **Sources** (`sources.json` and `feeds.json` together) are sorted by slug, then **Developer Sources** by name, then **Unclassified**. Source Files stay byte-identical; only the order of **Sources** in `index.json` changes.

## Design

### feeds.json

One file at the root of `main` (decisions 2 and 3):

```json
{
  "apptesters-ipa-repo": "https://repository.apptesters.org/",
  "some-bridge": "private"
}
```

- A map of **Source** slug → feed URL, sorted by slug. Values are an HTTPS URL or `"private"`.
- `"private"`: the feed's URL is in `bridges.json` in the **Backend**, under the same slug ([feed-collector](../feed-collector/spec.md) step 04). It never appears in this repository, the report, logs or `index.json`.
- The **Source**'s name, icon and website come from the feed itself. It starts at the Standard **Trust Level**.
- A slug that is already in `sources.json` means "this feed is read for that **Source**". A **Source** the **Aggregate Repo** already carries keeps its existing slug.

**Slug rules** (decision 3), in `src/feeds.js`, used by the loader, by a test over the real `feeds.json`, and by `source:check` ([contributing](../contributing/spec.md)):

- lowercase letters, digits and single dashes, 3–40 characters
- not only generic words: `repo`, `ipa`, `ipas`, `source`, `store`, `library`
- `unclassified` and `github-*` are reserved
- each slug at most once in `feeds.json` (the loader reads the raw text, because `JSON.parse` keeps only the last of two equal keys)
- a feed URL listed twice is refused, and so is the **Aggregate Repo**'s URL
- made from the feed's `name`: `suggestSlug(name)` gives the suggestion. Only `source:check` can see the name, so it checks this rule, and also that a slug shared with `sources.json` really is that **Source**, that an AltStore `identifier` is not already listed, and that no published slug was renamed (it reads our published files)

### Collectors

- A **Collector** has an id and a function `collect(ctx)` that returns one result per input: `{ input, entries, meta?, notModified?, http?, text? }` or `{ input, error }`.
  - `input` is `aggregate` or `feed:<slug>`. The colon cannot appear in a slug, so the two never clash.
  - `meta` is the feed's `name`, `identifier`, `iconURL` and `website`.
  - `text` is the **Aggregate Repo**'s raw file, for `--save-aggregate`.
- `ctx` holds `config`, `fetch`, `hostState`, `clock`, `log`, `aggregateFile`, the archive (read only, so a feed that answers `304` can re-list its **Entries**) and, after step 05, the input's saved state. No **Collector** reads IPAs, so `ctx` has no facts store or budget: inspection runs after the merge.
- An **Entry** has the **Aggregate Repo**'s shape: AltStore app fields with exactly one item in `versions[]` and a `downloadURL`.

### Polite fetcher

`src/polite-fetch.js` (step 06): `createPoliteFetch({ fetch, config, hostState, clock, checkInternet, log })` returns `get(url, { maxBytes, maxHops, headers, label })`. It is built on `limitedFetch` and applies the rules `inspect()` uses today:

- per-host concurrency and `ipaReads.delayMs`
- backoff on 403, 429 and 503, with `Retry-After`
- `hostState` (`hosts.json`) for unreachable hosts
- the offline stop
- the bot User-Agent and HTTPS only

`inspect()` uses the same host rules, so an IPA host and a feed host on one domain share one pause. `label` replaces the URL and host in log lines, for private feeds.

### Collect

1. Run both **Collectors**. Load `hostState` before *Collect* and save it after inspection, so both share it.
2. **Merge** by **Facts key**: two **Entries** with one key are one. A feed's copy wins over the **Aggregate Repo**'s; between two feeds, the slug that sorts first. The newest real URL is kept.
3. Add the result to the archive ([entry-archive](../entry-archive/spec.md)). The archive sets `sourceSlug` on first sight.
4. *Classify* in the order under *Decisions*. A feed-named **Source** that is not in `sources.json` gets a record: `slug`, `name` and `website` from the feed's `meta` (the slug when missing), `kind: "repository"`, and `iconFrom: { catalog: <feed URL> }` so `npm run icons:check` compares its saved icon. A private feed gets no `iconFrom`. A feed-named **Source** with no **Entries** gets no Source File and is listed in the report.

`runBuild` and `runSeed` both run *Collect*, so the seed reads every input, not only the **Aggregate Repo**.

### Failures, per input

- **One failing feed never stops the run.** Its **Entries** stay published from the archive. The report lists it with its error and the date of its last good read. A private feed is named by its slug only.
- `_state/upstreams.json` (step 05 owns this schema): `{ "<input>": { "lastGoodRead": "YYYY-MM-DD", "count": <Entries>, "http": { "etag"?, "lastModified"? } } }`. `http` stays `{}` until [feed-collector](../feed-collector/spec.md) step 02 fills it. A `304` counts as a good read (decision 8).
- The `minEntryRatio` check applies per feed, against its previous `count`. A shrunken feed counts as failed for that run: its **Entries** are not refreshed, and the archive keeps them.
- Only the **Aggregate Repo**'s failure stops publishing, as today, until [leave-aggregate-repo](../leave-aggregate-repo/spec.md) step 01 changes that.
- `upstreams.json` joins private-state/03's list of state files, with its merge rule: per input, the newer `lastGoodRead` wins.

## Non-goals

- No feed reader yet: [feed-collector](../feed-collector/spec.md).
- No GitHub releases, Telegram or website reading in this repository, ever (decisions 1 and 6). Those are **Bridges** built elsewhere.
- No change to IPA inspection rules or **Variants**.

## Rules this must keep

- Never change a published identity. Turning the **Aggregate Repo** into a **Collector** must not change any Source File.
- Never move published **Entries**: the `sources.json` rules come before `sourceSlug`, and `sourceSlug` is frozen on first sight.
- Treat everything collected as untrusted data.

## Steps

| # | Step | Blocked by | Status |
| --- | --- | --- | --- |
| 01 | ADR-0004 and the new terms | nothing | done 2026-12-27 ([closed](../closed.md)) |
| 02 | feeds.json and the slug rules | nothing | done 2026-12-27 ([closed](../closed.md)) |
| 03 | [The Aggregate Repo as the first Collector](issues/03-aggregate-collector.md) | entry-archive/02 | ready-for-agent |
| 04 | [Merge by Facts key, sourceSlug, and Sources named by feeds](issues/04-merge-and-source-slug.md) | 02, 03 | ready-for-agent |
| 05 | [Per-input failures and upstreams.json](issues/05-per-upstream-failures.md) | 04, private-state/03 | ready-for-agent |
| 06 | A polite fetcher shared with IPA inspection | nothing | done 2026-12-27 ([closed](../closed.md)) |

## Comments

> *This was generated by AI during triage.*

- The `upstreams/<id>.json` folder and the `github`, `telegram` and `website` kinds are gone. Feeds live in one `feeds.json` with the slug rules (roadmap decisions 1–6), so step 02 is now "feeds.json and the slug rules", and per-source-files/02 no longer blocks it (decision 24).
- Merging uses the **Facts key** (decision 14). Without a **Bridge** label, `sourceSlug` comes from the feed that first listed an **Entry**, so a published **Entry** never moves. Named **Sources** are sorted by slug (decision 16).
- The reviewer found that no polite fetcher exists and that the seed reads only the **Aggregate Repo**. New step 06 extracts the fetcher, and step 03 makes `runSeed` run *Collect* (decision 15).
- There is no `collectors` setting. leave-aggregate-repo's `input` is the only setting.
- `upstreams.json` joins private-state/03's list of state files (decision 11).

# Feed Collector: read the AltStore-format feeds in feeds.json

Status: ready-for-agent

Written 2026-12-22 (from direct-sources part 2 and own-collection part 2, which designed the same **Collector** twice, and from the Bridge decisions). Rewritten after triage on 2026-12-27. Part of the [roadmap](../roadmap.md); its *Triage decisions* win over this spec. Vocabulary: [GLOSSARY.md](../../GLOSSARY.md), plus **Upstream**, **Collector**, **Bridge**, **Wanted List** and **Backend** as the roadmap defines them. Facts: [docs/other-sources.md](../../docs/other-sources.md) and [docs/aggregate-repo.md](../../docs/aggregate-repo.md).

## Goal

Read every feed listed in `feeds.json` ourselves:

- the feeds the **Aggregate Repo** reads (about 60)
- feeds it misses or lags behind
- feeds contributors add
- **Bridges**, which are ordinary feeds

Private feeds are read from `bridges.json` in the **Backend**.

## What is true today (measured 2026-12-22)

- The fastsign.dev homepage lists about 60 AltStore-format feeds; together they give 87% of the **Aggregate Repo**'s **Entries**.
- Four feeds have gaps:
  - AppTesters: 274 older builds missing, the newest build of 7 apps missing, VSCO missing
  - Neoncat-OG: the newest build of 6 apps, VSCOPremium
  - CyPwn: 6 apps, and the newest build of 1
  - driftywinds: Elgato Stream Deck Mobile
- Feeds come in two AltStore shapes: `apps[].versions[]`, and the older flat one (`version` and `downloadURL` on the app). ESign and Feather files (`apps_esign.json`, `feather.json`) go through the same parser with no special code (triage decision). A file it cannot read is a failed feed.
- Some homepage links redirect (`bit.ly/Quantumsource-plus`) or are site roots that serve JSON (`repo.owo.network/`, `source.ryuksign.com/`).
- fastsign.dev mirrors 14 Telegram channels: their files are proxied through `fastsign.dev/d/<token>/<handle>/…`.
- Not measured: how many of the four gap feeds' IPA URLs differ from the **Aggregate Repo**'s (have a different **Facts key**). Step 03 measures it before anything is added.

## Design

### Reading a feed

- One `GET` per feed per run, through collect-step's polite fetcher (collect-step/06). It sends `If-None-Match` / `If-Modified-Since` from the feed's `http` record in `_state/upstreams.json` (collect-step/05).
- A `304` is a good read (roadmap decision 8). The feed re-lists the archived **Entries** whose `from` names it, at their saved positions, so they count as listed today.
- Limits:
  - 40 MB (the AppTesters catalog is 11 MB)
  - HTTPS only
  - at most 5 redirects
  - the bot User-Agent
  - one request at a time per host
- Parse both shapes into **Entries**: one **Entry** per version, carrying the app's fields, as the **Aggregate Repo** does. A version without an HTTPS `downloadURL` is skipped and counted in the report.
- The parser also returns the feed's `meta`: `name`, `identifier`, `iconURL`, `website`.
- A feed fails for that run when it:
  - does not parse
  - parses to nothing
  - repeats an earlier feed's `identifier` (in slug order; `duplicateIdentifiers` from collect-step/02)

  See collect-step's *Failures, per input*.
- Attribution follows collect-step: the `sources.json` rules first, then the feed's slug for an **Entry** first archived from it. A feed whose links all point at named **Sources** (the SideStore community feed points at apps' own GitHub releases) just adds builds to them.

### Private feeds

- `"<slug>": "private"` in `feeds.json` means the URL is in `bridges.json` in the **Backend**: `{ "<slug>": "<feed URL>" }`. The maintainer edits it there by hand. No run writes it.
- The URL never appears in this repository, the report, the step summary, logs, error messages or `index.json`. The polite fetcher gets the slug as its `label`.
- A missing `bridges.json`, or a missing slug in it, makes that feed fail with "private feed URL missing". The run goes on.
- `bridges.json` joins private-state/03's list of state files, with the rule "the **Backend**'s copy wins; never uploaded from a local seed".

### Which feeds

- **The four with gaps** come first, after measuring (step 03):
  - AppTesters (`https://repository.apptesters.org/`)
  - Neoncat-OG (`apps_altstore.json`)
  - CyPwn (`cypwn.json`)
  - driftywinds

  Each goes under its existing `sources.json` slug, or a new slug that follows the slug rules.
- **The rest of the homepage list** follows in batches (step 05), each URL final (redirects resolved once).
- **Contributed feeds** arrive through pull requests to `feeds.json` ([contributing](../contributing/spec.md)).
- If a batch brings more than 1,000 IPA URLs the facts store has never read, its first read is the maintainer's local seed run (`npm run seed`), not Actions (contributing's decision 15).

## Non-goals

- No reading of GitHub releases, Telegram or websites here (roadmap decisions 1 and 6). Their **Bridges** are ordinary feeds.
- No special label or approval for **Bridges** (decision 6).
- No switch away from the **Aggregate Repo**: [leave-aggregate-repo](../leave-aggregate-repo/spec.md).

## Rules this must keep

- Validate every app before writing; one bad version from a feed must not break a **Source File**.
- The IPA's facts win over the feed's.
- Be polite: conditional requests, one request at a time per host, the shared backoff.
- Feeds are untrusted: parse, never execute; escape every string as today.

## Steps

| # | Step | Blocked by | Status |
| --- | --- | --- | --- |
| 01 | Parse both feed shapes into Entries | nothing | done 2026-12-27 ([closed](../closed.md)) |
| 02 | The Feed Collector | 01, collect-step/05, collect-step/06 | done 2026-12-28 |
| 03 | [Measure, then add the four feeds with gaps](issues/03-gap-feeds.md) | 02 | ready-for-agent |
| 04 | [Private feeds from the Backend's bridges.json](issues/04-private-feeds.md) | 02, private-state/04 | ready-for-agent |
| 05 | [Add the rest of the Aggregate Repo's feeds](issues/05-all-aggregate-feeds.md) | 03 | ready-for-agent |

## Comments

> *This was generated by AI during triage.*

- Feeds come from `feeds.json`, not `upstreams/` files (roadmap decision 2). A **Bridge** is an ordinary feed with no approval list or Facts Summary line (decision 6). Step 04 is now private feeds from the **Backend**'s `bridges.json`.
- Two shapes only. ESign and Feather files go through the same parser with no special code (triage).
- A `304` is a good read and re-lists the feed's archived **Entries** (decision 8; reviewer).
- "AppTesters gives different URLs" was never measured. Step 03 measures it with a `--budget 0` trial build, and a large first read goes to the maintainer's seed run.
- References to a GitHub **Collector** are gone: that is a separate project publishing a feed.

> *This was generated by AI after step 02 was built (2026-12-28).*

The open questions of step 02 were decided like this:

- A feed must not hold the daily run: it gives up on 403, 429 and 503 after about 5 minutes. Other 5xx answers fail it for the run.
- Feed **Entries** get the same cleaning as the **Aggregate Repo**'s. An empty feed counts as failed. A `feeds.json` URL with a login in it is refused.
- A `304` carries over the last `identifier` (now kept in `upstreams.json`) for the duplicate check.

Still open for step 04: a private feed's host can be named in `hosts.json` and in inspection's logs if IPAs sit on the same host, because `label` only covers `get`.

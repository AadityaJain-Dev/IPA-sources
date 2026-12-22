# Feed Collector: read AltStore-format feeds and Bridges directly

Status: needs-triage

Written 2026-12-22 (from direct-sources part 2 and own-collection part 2, which designed the same **Collector** twice, and from the Bridge decisions). Part of the [roadmap](../roadmap.md). Vocabulary: [GLOSSARY.md](../../GLOSSARY.md), plus **Upstream**, **Collector** and **Bridge** as the roadmap defines them. Facts: [docs/other-sources.md](../../docs/other-sources.md) and [docs/aggregate-repo.md](../../docs/aggregate-repo.md).

## Goal

Read any AltStore-format feed ourselves: the feeds the **Aggregate Repo** reads (about 60), feeds it misses or lags behind, feeds contributors add, and **Bridges** that mirror Telegram channels and websites.

## What is true today (measured 2026-12-22)

- The fastsign.dev homepage lists about 60 AltStore-format feeds; together they give 87% of the **Aggregate Repo**'s **Entries**.
- Four feeds have gaps: AppTesters (274 older builds missing, newest build of 7 apps missing, VSCO missing), Neoncat-OG (newest of 6 apps, VSCOPremium), CyPwn (6 apps, newest of 1), driftywinds (Elgato Stream Deck Mobile).
- Feeds come in several shapes: AltStore (`apps[].versions[]`), the older flat AltStore (`version`, `downloadURL` on the app), and ESign/Feather variants (`apps_esign.json`, `feather.json`).
- Some homepage links redirect (`bit.ly/Quantumsource-plus`) or are site roots that serve JSON (`repo.owo.network/`, `source.ryuksign.com/`).
- fastsign.dev already acts as a Bridge for 14 Telegram channels: their files are proxied through `fastsign.dev/d/<id>/<handle>/…`.

## Design

### Reading a feed

- One plain `GET` per `feed` **Upstream** per run, with `If-None-Match` / `If-Modified-Since` from the last read (kept in `_state/upstreams.json`); a `304` reuses the archive.
- Size limit 40 MB (the AppTesters catalog is 11 MB), HTTPS only, at most 5 redirects, the bot User-Agent, one request at a time per host.
- Parse every shape above into **Entries**: one **Entry** per version, carrying the app's fields, as the **Aggregate Repo** does. A version without an HTTPS `downloadURL` is skipped and counted in the report.
- A feed that does not parse, or parses to nothing, is a failed **Upstream** for that run ([collect-step](../collect-step/spec.md)).
- **Entries** are classified by **Download Origin**, never by the feed that listed them. A feed whose links all point elsewhere (the SideStore community feed points at apps' own GitHub releases) simply adds builds to those **Sources**.

### Bridges

- A `telegram` or `website` **Upstream** may name a `bridge` feed URL. It is read like any feed, and every **Entry** from it gets the **Upstream**'s `sourceSlug`, because its links point at the Bridge's host, not at the original.
- **Only approved Bridges are read.** `bridges.json` on `main` lists them, edited only by the maintainer: `{ "<bridge feed URL>": { "operator": "<who runs it>", "approved": "<date>", "note": "…" } }`. A `bridge` not listed is recorded and not read; the report says it awaits approval.
- Approval is separate from the channel's **Trust Level**: a Bridge is a third party serving the files and could swap an IPA. The IPA's facts are still read from the mirrored file, so a swapped tweak shows as a different **Fingerprint**.
- The **Facts Summary** of a Bridge build gets one line: `• File mirrored by <host>` when the download link is on the Bridge's own host (a Telegram mirror), or `• Listed by <bridge host>` when it points at the original site (a website Bridge links to the site's own downloads).
- A Bridge can also mirror a channel the **Aggregate Repo** already carries through fastsign. Its builds have different URLs, so they are new **Entries** in the same **Source**; `orderBuilds` keeps one per `version`+`buildVersion`.

### Which feeds

- **The four with gaps** come first: AppTesters (`https://repository.apptesters.org/`), Neoncat-OG (`apps_altstore.json`), CyPwn (`cypwn.json`), driftywinds.
- **The rest of the homepage list** follows, each as an `upstreams/` file with its final URL (redirects resolved once by hand).
- **Contributed feeds** arrive through [contributing](../contributing/spec.md).

## Non-goals

- No attribution by feed (ADR-0001, second rejected option).
- No reading of Telegram or websites (the roadmap's boundary); only their **Bridges**.
- No switch away from the **Aggregate Repo**: [leave-aggregate-repo](../leave-aggregate-repo/spec.md).

## Rules this must keep

- Validate every app before writing; one bad version from a feed must not break a **Source File**.
- The IPA's facts win over the feed's.
- Be polite: conditional requests, one request at a time per host, the shared backoff.
- Feeds are untrusted: parse, never execute; escape every string as today.

## Steps

| # | Step | Blocked by | Status |
| --- | --- | --- | --- |
| 01 | [Parse every feed shape into Entries](issues/01-feed-parser.md) | nothing | ready-for-agent |
| 02 | [The Feed Collector](issues/02-feed-collector.md) | 01, collect-step/05 | ready-for-agent |
| 03 | [Add the four feeds with gaps](issues/03-gap-feeds.md) | 02 | ready-for-agent |
| 04 | [Approved Bridges](issues/04-bridges.md) | 02, collect-step/04 | ready-for-agent |
| 05 | [Add the rest of the Aggregate Repo's feeds](issues/05-all-aggregate-feeds.md) | 03 | ready-for-human |

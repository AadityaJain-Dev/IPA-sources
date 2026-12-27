# Collect Entries only from JSON: the Aggregate Repo and AltStore-format feeds

The **Aggregate Repo** was the only input. We want to read feeds beside it and let contributors add **Sources**, so we had to decide how far this repository goes to get **Entries**. Decided 2026-12-27, before any feed is read, as decisions 1, 4, 5 and 6 of the [roadmap](../../.scratch/roadmap.md)'s *Triage decisions*.

This repository reads only the **Aggregate Repo** and AltStore-format feeds. It never hosts an IPA, scrapes a website, reads GitHub releases or runs a Telegram client.

- **Contributors submit only a feed** (decision 1), an AltStore-format JSON. Scraping, hosting and keeping it working is the feed owner's job. We check it and treat it exactly like the **Aggregate Repo**.
- **A GitHub project that publishes its own source JSON is an ordinary feed** (decision 4). There is no GitHub-specific file.
- **What has no feed goes on a Wanted List** (decision 5): `wanted/github.json`, `wanted/telegram.json` or `wanted/websites.json`. Anyone may add to one by pull request. This repository never fetches from them.
- **A Bridge is built in another repository** for a **Wanted List** entry (decision 6). Once its feed is added it is an ordinary feed, with no special label and no separate approval.

## Why read feeds at all

[ADR-0001](0001-source-from-download-origin.md) weighed fetching feeds only as a way to attribute **Entries**. There are three other reasons:

- The **Aggregate Repo** is a single point of failure, behind Cloudflare. If it goes, every **Source File** stops updating the same day.
- It misses apps: on 2026-12-22, 9 apps in feeds it reads, and 17 that publish their IPAs on GitHub ([other sources](../other-sources.md)). The GitHub ones need a **Bridge**, or a feed of their own.
- Contributors must be able to add **Sources** it does not carry.

## Attribution

A feed also says which **Source** an **Entry** may belong to. The order is:

1. The **Download Origin** rules of `sources.json`, as before, so no published **Entry** of a **Source** listed there moves.
2. As before: a **Developer Source** for GitHub releases, wherever the **Entry** was first seen (roadmap decision 33).
3. The **Entry**'s `sourceSlug`: the slug of the feed that listed it when it was first archived.
4. **Unclassified**.

`sourceSlug` is set once, when an **Entry** is first archived, and never changes. An **Entry** first seen only through the **Aggregate Repo** has none, so it never moves to a feed's **Source** later. This lets a new feed, or a **Bridge** whose links point at its own host, fill its own **Source**. A developer's GitHub releases always stay in that developer's **Developer Source**, so its subscribers keep every update whichever feed listed the build first.

## Considered Options

- **Stay on the Aggregate Repo only**: rejected, for the three reasons above.
- **Also read GitHub releases, Telegram channels and websites here**: rejected. Each is another reader to keep working, and that job, like hosting the files, belongs to whoever publishes the feed.
- **Read only JSON**: chosen. One format covers every feed, and anything else can join by being turned into it.

## Consequences

- What has no feed brings nothing directly until someone builds a **Bridge**. The Telegram channels keep arriving only through the **Aggregate Repo** until then.
- The cost that made ADR-0001 reject the feeds comes back: one request per feed per run, and each feed to keep working. One failing feed must not stop a run.
- Because the **Developer Source** step comes before `sourceSlug`, a feed that only re-lists GitHub releases fills no **Source** of its own, and a GitHub **Bridge**'s builds land in **Developer Sources**, as they do today through the **Aggregate Repo**. The maintainer chose this (roadmap decision 33) so that people subscribed to a **Developer Source** never miss a build.

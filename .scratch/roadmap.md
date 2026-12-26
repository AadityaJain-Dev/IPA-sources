# Roadmap: from one Aggregate Repo to Sources anyone can add

Written 2026-12-22, when four overlapping specs (own-collection, direct-sources, website-scraping, contributed-sources) were rewritten into the nine below. Vocabulary: [GLOSSARY.md](../GLOSSARY.md). How tickets work: [docs/agents/issue-tracker.md](../docs/agents/issue-tracker.md).

## Where this is going

Today the site has one input, Alan's Gigantic Repo (the **Aggregate Repo**). These specs let it read AltStore-format feeds and GitHub releases directly, keep every **Entry** it has ever seen, survive the **Aggregate Repo** going away, and let anyone add a **Source** through an issue or a pull request.

## The boundary (also in [AGENTS.md](../AGENTS.md))

This repository reads JSON (AltStore-format feeds and GitHub's releases API) and does everything after that: IPA facts, **Variants**, **Source Files**, the site. It **never hosts an IPA file, never scrapes a website and never runs a Telegram client**. A **Source** we cannot read that way (a Telegram channel, a website without a feed) is recorded here and read through a **Bridge**: a feed that a separate project publishes by mirroring it. The two Bridge specs live here so they can be copied to their own repository or handed to someone; nothing from them is built in this one.

## Terms these specs use before the glossary has them

The glossary is updated when the first of these is built (step [collect-step/01](collect-step/issues/01-adr-and-glossary.md)), not before.

- **Upstream**: a place **Entries** come from: an AltStore-format feed, a GitHub repository, a Telegram channel or a website. Recorded in `upstreams/<id>.json`. _Avoid_: source (that is who published the **Entry**).
- **Collector**: code that reads one kind of **Upstream** and returns **Entries** in the **Aggregate Repo**'s shape. There are three: the **Aggregate Repo** itself, feeds, and GitHub releases.
- **Bridge**: an AltStore-format feed published outside this project that mirrors an **Upstream** we cannot read ourselves.
- **Source** is broadened to: "Who published an **Entry**: an app repository, a Telegram channel or a website, whether its **Entries** reach us through the **Aggregate Repo** or an **Upstream**." (Today it reads "An upstream feed the **Aggregate Repo** collects **Entries** from", which stops being true once **Upstreams** exist.)

## The specs, in order

| Spec | What it does | Needs first |
| --- | --- | --- |
| [per-source-files](per-source-files/spec.md) | One file per **Source** in `sources/`; `variant-overrides.json` | nothing |
| [entry-archive](entry-archive/spec.md) | Keep every **Entry** ever seen, until its IPA is `unreadable` | nothing |
| [collect-step](collect-step/spec.md) | **Upstreams**, the **Collector** contract, merging, `sourceSlug`, per-**Upstream** failures, ADR-0004 | per-source-files, entry-archive |
| [feed-collector](feed-collector/spec.md) | Read AltStore-format feeds and approved **Bridges** | collect-step |
| [github-collector](github-collector/spec.md) | Read GitHub releases and IPAs committed to a repository | collect-step |
| [leave-aggregate-repo](leave-aggregate-repo/spec.md) | Read both inputs side by side, measure coverage, then switch | feed-collector |
| [contributing](contributing/spec.md) | Guides for people and agents, templates, PR tests, `source:check`, requested **Sources**, "Not updated since" | per-source-files; later steps follow each **Collector** |
| [telegram-bridge](telegram-bridge/spec.md) | **Separate project**: mirror Telegram channels and publish a feed | nothing here |
| [website-bridge](website-bridge/spec.md) | **Separate project**: read websites without a feed and publish a feed | nothing here |
| [ipa-reread](ipa-reread/spec.md) | Read every IPA once more for richer facts (tweak files, settings bundles, extension types, App Store metadata, icons) and a shorter **Facts Summary** | nothing (its step 01 can start today) |
| [source-categories](source-categories/spec.md) | One AltStore `category` per app from the IPA's App Store genre; the full genre on the site | ipa-reread (its step 06 reads the genre from `iTunesMetadata.plist`) |

```
per-source-files ─┐
                  ├─> collect-step ─┬─> feed-collector ──> leave-aggregate-repo
entry-archive ────┘                 └─> github-collector

contributing 01 (guides, templates, PR tests)   needs nothing
contributing 02 (source:check)                  needs per-source-files
contributing 03 (requested Sources)             needs collect-step 02
contributing 04 / 05 (open feeds / GitHub)      need feed-collector 04 / github-collector 02
contributing 06 (Not updated since)             needs collect-step 05

telegram-bridge, website-bridge: built elsewhere; each ends by offering its feed here as a Bridge

source-categories 01 (category in Source Files)  needs the IPA re-read (genre in the facts store)
source-categories 02 (genres on the site)        needs source-categories 01
```

`source-categories` (added 2026-12-27) stands apart from the collection work: it waits only on the IPA re-read.

Three things need nothing and can start today: `per-source-files/01`, `entry-archive/01` and `contributing/01`. `collect-step/01` (ADR and glossary) is documentation and can go any time.

## Rules for every spec

- **Steps are small.** Each step is one pull request a reviewer can read in one sitting, test-first where code changes, with `docs/design.md` updated in the same change. A step's file says what blocks it (`Blocked by: 02` in the same spec, `collect-step/03` in another).
- **Never change a published identity**: slugs, `identifierPrefix`, **Variant IDs**. Moving **Entries** from one published **Source** to another counts.
- **Never move published Entries** to a new **Source**. A better name is a display-name change.
- **One content rule.** A **Source** or **Upstream** is refused only for technical or malware reasons: a download that needs a login, a CAPTCHA or a link shortener; plain HTTP; a `robots.txt` that disallows us; a feed that does not parse; confirmed malware reports. The maintainer may refuse anything else and says why. The bar is the **Sources** already published, so tweaked and decrypted apps are not refused for that alone.
- **Nothing hosted, nothing scraped, no Telegram client** (the boundary above).
- Validate every app before writing; versions newest-first with no repeated `version`+`buildVersion`; the IPA's facts win; no filtering by age, iOS version or device; minimal npm dependencies; be polite to every host; treat everything downloaded as data.

## Comments

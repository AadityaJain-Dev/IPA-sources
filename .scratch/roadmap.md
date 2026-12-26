# Roadmap: from one Aggregate Repo to Sources anyone can add

Written 2026-12-22, when four overlapping specs (own-collection, direct-sources, website-scraping, contributed-sources) were rewritten into the nine below. Vocabulary: [GLOSSARY.md](../GLOSSARY.md). How tickets work: [docs/agents/issue-tracker.md](../docs/agents/issue-tracker.md).

## Where this is going

Today the site has one input, Alan's Gigantic Repo (the **Aggregate Repo**). These specs let it read AltStore-format feeds and GitHub releases directly, keep every **Entry** it has ever seen, survive the **Aggregate Repo** going away, and let anyone add a **Source** through an issue or a pull request.

Since 2026-12-27 a second track (Track B below) reads richer facts from every IPA, keeps that data private while the code stays public, and grows the site from one page into app, tweak and developer pages with search.

## The boundary (also in [AGENTS.md](../AGENTS.md))

This repository reads JSON (AltStore-format feeds and GitHub's releases API) and does everything after that: IPA facts, **Variants**, **Source Files**, the site. It **never hosts an IPA file, never scrapes a website and never runs a Telegram client**. A **Source** we cannot read that way (a Telegram channel, a website without a feed) is recorded here and read through a **Bridge**: a feed that a separate project publishes by mirroring it. The two Bridge specs live here so they can be copied to their own repository or handed to someone; nothing from them is built in this one.

## Terms these specs use before the glossary has them

The glossary is updated when the first of these is built (step [collect-step/01](collect-step/issues/01-adr-and-glossary.md)), not before.

- **Upstream**: a place **Entries** come from: an AltStore-format feed, a GitHub repository, a Telegram channel or a website. Recorded in `upstreams/<id>.json`. _Avoid_: source (that is who published the **Entry**).
- **Collector**: code that reads one kind of **Upstream** and returns **Entries** in the **Aggregate Repo**'s shape. There are three: the **Aggregate Repo** itself, feeds, and GitHub releases.
- **Bridge**: an AltStore-format feed published outside this project that mirrors an **Upstream** we cannot read ourselves.
- **Source** is broadened to: "Who published an **Entry**: an app repository, a Telegram channel or a website, whether its **Entries** reach us through the **Aggregate Repo** or an **Upstream**." (Today it reads "An upstream feed the **Aggregate Repo** collects **Entries** from", which stops being true once **Upstreams** exist.)

## The specs, in order

Two tracks run side by side. They meet only at the shared files listed below.

### Track A: collection (more inputs, and leaving the Aggregate Repo)

| Spec | What it does | Needs first |
| --- | --- | --- |
| [per-source-files](per-source-files/spec.md) | One file per **Source** in `sources/`; `variant-overrides.json` | nothing |
| [entry-archive](entry-archive/spec.md) | Keep every **Entry** ever seen, until its IPA is `unreadable` | nothing |
| [collect-step](collect-step/spec.md) | **Upstreams**, the **Collector** contract, merging, `sourceSlug`, per-**Upstream** failures, ADR-0004 | per-source-files, entry-archive |
| [feed-collector](feed-collector/spec.md) | Read AltStore-format feeds and approved **Bridges** | collect-step (its 01 needs nothing) |
| [github-collector](github-collector/spec.md) | Read GitHub releases and IPAs committed to a repository | collect-step |
| [leave-aggregate-repo](leave-aggregate-repo/spec.md) | Read both inputs side by side, measure coverage, then switch | feed-collector |
| [contributing](contributing/spec.md) | Guides for people and agents, templates, PR tests, `source:check`, requested **Sources**, "Not updated since" | per-source-files; later steps follow each **Collector** |
| [telegram-bridge](telegram-bridge/spec.md) | **Separate project**: mirror Telegram channels and publish a feed | nothing here |
| [website-bridge](website-bridge/spec.md) | **Separate project**: read websites without a feed and publish a feed | nothing here |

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
```

### Track B: IPA data and the website (added 2026-12-27)

| Spec | What it does | Needs first |
| --- | --- | --- |
| [private-state](private-state/spec.md) | Move `_state` to the private repository `IPA-sources-data`; the code stays public | nothing |
| [ipa-reread](ipa-reread/spec.md) | Read every IPA once more for richer facts (tweak files, settings bundles, extension types, App Store details, icons, dates) and a shorter **Facts Summary** | nothing; its run (17) needs private-state 04 |
| [source-categories](source-categories/spec.md) | One of the eight Store `category` values per app; the full App Store genre on the site | ipa-reread 11 |
| [website-framework](website-framework/spec.md) | Move the site to Astro with Svelte islands, same behaviour and security policy | nothing |
| [website-features](website-features/spec.md) | App pages, search (App Store links too), tweak stats and pages, developer pages, **Source** quality figures, "what's new" feed | website-framework 02; its 01 needs nothing |

```
private-state 01 ADR, 02 --state, 03 sync, 07 archive ─┬─> 06 copy state (you) ─> 04 workflow switch ─> 08 history (you)
                                                       └─> 05 seed commands
ipa-reread 03 facts version ─┬─> 04 v2 facts ─┬─> 10 main program, 11 iTunesMetadata
                             └─> 12 pass runner ┴─> 13 tweak files, 14 settings, 15 extensions, 16 icons
ipa-reread 05–09 pure modules ──> wired in by 10–16
ipa-reread 10, 11, 13–16 + private-state 04 ──> 17 re-read run (you)
ipa-reread 01 layout + 13–15 ──> 18 Facts Summary with new facts
ipa-reread 11 ──> source-categories 01 ──> source-categories 02 (also needs website-features 02)
website-framework 01 ─┬─> 02 index page ─┬─> 04 workflow ──> website-features 08
                      └─> 03 checks ─────┘
website-features 01 + website-framework 02 ─┬─> 02 app pages ─┬─> 03 search, 05 developers
                                            ├─> 04 tweaks
                                            └─> 06 quality figures
website-features 07 feed needs entry-archive 02 and private-state 07
```

## What can start right now

Everything below has no open blocker. Each item is one agent; check the shared-files table before running two agents on the same file.

**Agents:**
- ipa-reread: 01 (Facts Summary layout), 02 (sample), 03 (facts version), 05 (Mach-O), 06 (strings and settings labels), 07 (CgBI PNG), 08 (extension labels), 09 (iTunesMetadata allowlist)
- private-state: 01 (ADR and docs), 02 (`--state` folder), 03 (sync module), 07 (archive instead of prune)
- website-framework: 01 (ADR and Astro scaffold)
- website-features: 01 (site data collections)
- Track A: per-source-files 01, entry-archive 01, contributing 01, collect-step 01 (ADR and glossary), feed-collector 01 (feed parser)

**You (the maintainer):**
- Create the `DATA_REPO_TOKEN` secret: a fine-grained token for `IPA-sources-data` only, with *Contents: Read and write*. Keep `IPA-sources-data` empty until private-state 06.
- Triage the `needs-triage` specs: ipa-reread, private-state, website-framework, website-features, source-categories.
- Decide telegram-bridge 01 (`needs-info`).
- Later:
  - private-state 06 (copy state) and 08 (rewrite `publish` history)
  - ipa-reread 17 (the re-read run)
  - filling `tweaks.json` (website-features 04)

**Suggested priority:** private-state first (01, 02, 03 now, then 06 → 04), so the re-read data is never public. Meanwhile, the first ipa-reread wave and website-framework 01 can run.

## Shared files (coordinate parallel agents)

Two agents editing the same file at the same time will conflict. Run these one after the other, or expect a small merge.

| File | Touched by |
| --- | --- |
| `src/source-file.js` | ipa-reread 01, 16, 18; source-categories 01 |
| `src/cli.js` | ipa-reread 03, 12; private-state 02, 05; entry-archive 03 |
| `src/pipeline.js` | ipa-reread 12; private-state 02; entry-archive 02; collect-step 03–05 |
| `src/facts-store.js` | ipa-reread 03; private-state 07 |
| `src/ipa-reader.js` | ipa-reread 04, 10, 11 |
| `src/seed-upload.js` | private-state 05; entry-archive 03 |
| `.github/workflows/publish.yml` | private-state 04; website-framework 04 |
| `docs/design.md` | almost every step (keep each edit to its own section) |

## Rules for every spec

- **Steps are small.** Each step is one pull request a reviewer can read in one sitting, test-first where code changes, with `docs/design.md` updated in the same change. A step's file says what blocks it (`Blocked by: 02` in the same spec, `collect-step/03` in another).
- **Never change a published identity**: slugs, `identifierPrefix`, **Variant IDs**. Moving **Entries** from one published **Source** to another counts.
- **Never move published Entries** to a new **Source**. A better name is a display-name change.
- **One content rule.** A **Source** or **Upstream** is refused only for technical or malware reasons: a download that needs a login, a CAPTCHA or a link shortener; plain HTTP; a `robots.txt` that disallows us; a feed that does not parse; confirmed malware reports. The maintainer may refuse anything else and says why. The bar is the **Sources** already published, so tweaked and decrypted apps are not refused for that alone.
- **Nothing hosted, nothing scraped, no Telegram client** (the boundary above).
- Validate every app before writing; versions newest-first with no repeated `version`+`buildVersion`; the IPA's facts win; no filtering by age, iOS version or device; minimal npm dependencies; be polite to every host; treat everything downloaded as data.

## Comments

# Roadmap: from one Aggregate Repo to Sources anyone can add

Written 2026-12-22, when four overlapping specs (own-collection, direct-sources, website-scraping, contributed-sources) were rewritten into the nine below. Vocabulary: [GLOSSARY.md](../GLOSSARY.md). How tickets work: [docs/agents/issue-tracker.md](../docs/agents/issue-tracker.md).

## Where this is going

Today the site has one input, Alan's Gigantic Repo (the **Aggregate Repo**). These specs let it read AltStore-format feeds directly, keep every **Entry** it has ever seen, survive the **Aggregate Repo** going away, and let anyone add a feed with one line in a pull request.

Since 2026-12-27 a second track (Track B below) reads richer facts from every IPA, keeps that data private while the code stays public, and grows the site from one page into app, tweak and developer pages with search.

## The boundary (also in [AGENTS.md](../AGENTS.md))

This repository reads JSON (the **Aggregate Repo** and AltStore-format feeds) and does everything after that: IPA facts, **Variants**, **Source Files**, the site. It **never hosts an IPA file, never scrapes a website, never reads GitHub releases and never runs a Telegram client** (decisions 1–6 below). A GitHub repository, Telegram channel or website without a feed goes on a **Wanted List**; someone builds a **Bridge** for it in another repository and submits its feed. The three Bridge specs (github-collector, telegram-bridge, website-bridge) live here only until the maintainer moves them to their own repositories; nothing from them is built in this one.

## Terms these specs use before the glossary has them

The glossary is updated when the first of these is built (collect-step/01, done 2026-12-27), not before.

- **Upstream**: a place **Entries** come from: the **Aggregate Repo** or an AltStore-format feed listed in `feeds.json`. _Avoid_: source (that is who published the **Entry**).
- **Collector**: code that reads one kind of **Upstream** and returns **Entries** in the **Aggregate Repo**'s shape. There are two: the **Aggregate Repo** and feeds.
- **Wanted List**: a list in `wanted/` of GitHub repositories, Telegram channels or websites that have no feed yet. Anyone may add to it; this repository never fetches from it.
- **Bridge**: a feed someone builds, in another repository, for an entry on a **Wanted List**. Once submitted it is an ordinary feed.
- **Backend**: the private repository that holds the run's state (`_state`). Its name is the repository secret `BACKEND_REPO` (a secret, so Actions masks the name in public logs).
- **Source** is broadened to: "Who published an **Entry**: an app repository, a Telegram channel or a website, whether its **Entries** reach us through the **Aggregate Repo** or an **Upstream**." (Today it reads "An upstream feed the **Aggregate Repo** collects **Entries** from", which stops being true once **Upstreams** exist.)

## The specs, in order

Two tracks run side by side and meet only at the shared files listed below. **Track B comes first** (decision 23's focus): the re-read and the **Backend**.

### Track B: IPA data and the Backend (first)

| Spec | What it does | Needs first |
| --- | --- | --- |
| [private-state](private-state/spec.md) | Move `_state` to the private **Backend**; the code stays public | nothing |
| [ipa-reread](ipa-reread/spec.md) | Read every IPA once more for richer facts (tweak files, settings bundles, extension types, App Store details, icons, dates) and a shorter **Facts Summary** | nothing; its run (17) needs private-state 04 |
| [app-store-lookup](app-store-lookup/spec.md) | Keep each App's App Store details (name, developer, genre, description, dates) from Apple's public lookup API, each app checked monthly; data only | nothing |
| [source-categories](source-categories/spec.md) | One of the eight Store `category` values per app in **Source Files** (02, the site part, is on hold) | app-store-lookup 01 |
| [store-fields](store-fields/spec.md) | Tint colours from app icons, and a written description and tint for each **Source File** | shared-bundle-ids 01 |
| [website-framework](website-framework/spec.md) | **On hold** (`needs-triage`): move the site to Astro with Svelte islands | the redesign discussion |
| [website-features](website-features/spec.md) | **On hold** (`needs-triage`): app, tweak and developer pages, search, quality figures, "what's new" feed | the redesign discussion |

```
Done 2026-12-27: private-state 01, 02, 03; ipa-reread 02, 03, 05, 07, 08, 09, 19.

private-state 04 workflow ──(merge gate: 06 fill the Backend, you)─┬─> 07 archive orphans (+ ipa-reread 21)
                                                                   └─> 08 rewrite publish history (you)
ipa-reread 21 split facts store ─> private-state 05 seed commands ─┬─> entry-archive 03
                                                                   └─> ipa-reread 12 pass runner
ipa-reread 01 layout, 04 v2 facts, 06 strings and labels, 21   (now)
ipa-reread 04 ─┬─> 10 main program, 11 iTunesMetadata
               └─> 13 tweak files, 14 settings, 15 extensions, 16 icons (+12; 14 also needs 06)
ipa-reread 20 maker patches: on hold (decision 29)
ipa-reread 10, 11, 13–16 + private-state 04 ─> 17 re-read run (done)
ipa-reread 01, 10, 13–15 ─> 18 Facts Summary with new facts
app-store-lookup 01 ─┬─> source-categories 01
                    └─> app-store-lookup 02 screenshots
shared-bundle-ids 01 ─> store-fields 01 app tint ─> 02 Source description and tint
```

### Track A: collection (more feeds, and leaving the Aggregate Repo)

| Spec | What it does | Needs first |
| --- | --- | --- |
| [per-source-files](per-source-files/spec.md) | Only `variant-overrides.json` now; `sources.json` stays one file (decision 24) | nothing |
| [entry-archive](entry-archive/spec.md) | Keep every **Entry** ever seen, keyed by **Facts key**; inspect and prune every published **Entry** | nothing; its 03 needs private-state 05 |
| [collect-step](collect-step/spec.md) | ADR-0004, `feeds.json` and slug rules, the **Collector** contract, merging, per-feed failures, a shared polite fetcher | entry-archive 02 (for 03) |
| [feed-collector](feed-collector/spec.md) | Read the feeds in `feeds.json`, including private ones from the **Backend** | collect-step 05, 06 |
| [leave-aggregate-repo](leave-aggregate-repo/spec.md) | Read both inputs side by side, measure coverage, then switch | feed-collector 02 |
| [contributing](contributing/spec.md) | Guides, templates, PR tests, **Wanted Lists**, `source:check` for one feed, "Not updated since" | collect-step 02 |
| [github-collector](github-collector/spec.md) | **Separate project** (`ready-for-human`): a **Bridge** that reads `wanted/github.json` and publishes a feed | contributing 07 |
| [telegram-bridge](telegram-bridge/spec.md) | **Separate project** (`needs-info`): mirror Telegram channels as a feed | its decisions; contributing 07 |
| [website-bridge](website-bridge/spec.md) | **Separate project** (`ready-for-human`): read websites without a feed and publish a feed | contributing 07 |

```
entry-archive 01 ─> 02 ─> collect-step 03 ─┐
collect-step 02 feeds.json ────────────────┴─> 04 merge ─> 05 failures (+ private-state 03) ─┐
collect-step 06 polite fetcher ──────────────────────────────────────────────────────────────┤
feed-collector 01 parser ────────────────────────────────────────────────────────────────────┴─> feed-collector 02
feed-collector 02 ─┬─> 03 gap feeds ─> 05 remaining feeds ─┐
                   ├─> 04 private feeds (+ private-state 04)│
                   └─> leave-aggregate-repo 01 ─> 02 coverage (+ private-state 03) ─┴─> 04 switch (you)

contributing 07 Wanted Lists (now) ─┬─> 01 guides (+ collect-step 02) ─┬─> 02 source:check (+ feed-collector 01)
                                    │                                  └─> 06 Not updated since (+ collect-step 05)
                                    └─> leave-aggregate-repo 03, and the three Bridge projects
```

## What can start right now

Everything below has no open blocker. Each item is one agent; check the shared-files table before running two agents on the same file.

**Agents, Track B first:**
- ipa-reread 23 (a host that answered this run is skipped for the run only)

**Agents, Track A, when there is room:**
- entry-archive 02, per-source-files 01, contributing 07, ipa-reread 24, app-store-lookup 01
- After app-store-lookup 01: source-categories 01 and app-store-lookup 02. After shared-bundle-ids 01: store-fields 01, then 02.
- shared-bundle-ids 01 is built, on its own branch (2026-12-28)

**You (the maintainer):**
- telegram-bridge 01 (`needs-info`): research the four decisions and how fastsign does it.
- Later: private-state 08 (rewrite `publish` history), leave-aggregate-repo 04 (switch), moving the three Bridge specs to their own repositories, and the website redesign.

## Shared files (coordinate parallel agents)

Two agents editing the same file at the same time will conflict. Run these one after the other, or expect a small merge.

| File | Touched by |
| --- | --- |
| `src/cli.js` | private-state 05; ipa-reread 12; per-source-files 01; entry-archive 03 |
| `src/pipeline.js` | ipa-reread 12; per-source-files 01; source-categories 01; entry-archive 02, 03; collect-step 03–05; feed-collector 02; leave-aggregate-repo 01, 02; contributing 06; shared-bundle-ids 01; app-store-lookup 01; app-store-lookup 02 |
| `src/collect.js` (new) | collect-step 03–05; feed-collector 02; leave-aggregate-repo 01 |
| `src/state-files.js` | ipa-reread 21; private-state 07; ipa-reread 12–16; entry-archive 03; collect-step 05; feed-collector 04; leave-aggregate-repo 02 |
| `src/source-file.js`, `src/summary-facts.js` | ipa-reread 01, 16, 18, 24; source-categories 01; shared-bundle-ids 01; app-store-lookup 02; store-fields 01, 02 |
| `src/icon-pass.js` | shared-bundle-ids 01; store-fields 01 |
| `src/site.js` (report, `index.json`) | source-categories 01; collect-step 05; entry-archive 02; leave-aggregate-repo 02; contributing 06; shared-bundle-ids 01 |
| `src/facts-store.js` | ipa-reread 04, 21; private-state 07 |
| `src/zip.js`, `src/ipa-reader.js` | ipa-reread 04; `ipa-reader.js` also 10, 11 |
| `src/inspector.js`, `src/limited-fetch.js` | collect-step 06; ipa-reread 12 |
| `src/polite-fetch.js` | ipa-reread 23; app-store-lookup 01 |
| `src/sources.js` | per-source-files 01; collect-step 04 |
| `src/config.js`, `config.json` | private-state 05; ipa-reread 12; leave-aggregate-repo 01; app-store-lookup 01 |
| `src/seed-upload.js` | ipa-reread 21; private-state 05; entry-archive 03; app-store-lookup 01 |
| `src/page/` | contributing 06 (one label; the website is otherwise on hold) |
| `feeds.json` | collect-step 02; feed-collector 03, 05 |
| `.github/workflows/publish.yml` | private-state 04 |
| `.github/workflows/test.yml` | contributing 01, 02 |
| `AGENTS.md`, `README.md` | private-state 04; contributing 01, 07 |
| `GLOSSARY.md` | collect-step 01; ipa-reread 03, 04, 06, 20 |
| `docs/design.md` | almost every step (keep each edit to its own section) |

## Rules for every spec

- **Steps are small.** Each step is one pull request a reviewer can read in one sitting, test-first where code changes, with `docs/design.md` updated in the same change. A step's file says what blocks it (`Blocked by: 02` in the same spec, `collect-step/03` in another).
- **Never change a published identity**: slugs, `identifierPrefix`, **Variant IDs**. Moving **Entries** from one published **Source** to another counts.
- **Never move published Entries** to a new **Source**. A better name is a display-name change.
- **One content rule.** A **Source** or **Upstream** is refused only for technical or malware reasons: a download that needs a login, a CAPTCHA or a link shortener; plain HTTP; a `robots.txt` that disallows us; a feed that does not parse; confirmed malware reports. The maintainer may refuse anything else and says why. The bar is the **Sources** already published, so tweaked and decrypted apps are not refused for that alone.
- **Nothing hosted, nothing scraped, no GitHub releases, no Telegram client** (the boundary above).
- Validate every app before writing; versions newest-first with no repeated `version`+`buildVersion`; the IPA's facts win; no filtering by age, iOS version or device; minimal npm dependencies; be polite to every host; treat everything downloaded as data.

## Triage decisions (2026-12-27)

The maintainer's answers when every spec was triaged. Specs and tickets were rewritten to match; where a spec and this list disagree, this list wins.

**Focus.** The IPA re-read and the move of `_state` to the **Backend** come first. The website stays as it is until both are done; then it is redesigned and features are added.

**What this repository reads**
1. Contributors submit only an AltStore-format JSON feed. Scraping, hosting and keeping it working is the feed owner's job. We check it and treat it exactly like the **Aggregate Repo**.
2. Public feeds live in one `feeds.json` at the root: a map of **Source** slug → feed URL, sorted by slug. The **Source**'s name, icon and website come from the feed itself, and it starts at the Standard **Trust Level**. A feed shared privately is `"<slug>": "private"`, and its URL is in `bridges.json` in the **Backend**, under the same slug. Its owner sends the URL by email to the address on the maintainer's GitHub profile.
3. Slug rules, checked by a test and by `source:check` with a suggested slug: lowercase letters, digits and single dashes, 3–40 characters; made from the feed's `name`; not only generic words (`repo`, `ipa`, `ipas`, `source`, `store`, `library`); unique across `sources.json` and `feeds.json`; `unclassified` and `github-*` reserved; a feed whose URL or AltStore `identifier` is already listed is refused; a **Source** the **Aggregate Repo** already carries keeps its existing slug; never renamed once published.
4. A GitHub project that publishes its own source JSON is an ordinary feed. There is no GitHub-specific file.
5. Three **Wanted Lists**, open to anyone's pull request and never fetched by this repository: `wanted/github.json` (`owner/repo`), `wanted/telegram.json` (channel handle, no link) and `wanted/websites.json` (written `www(dot)example(dot)com`, never a working link). A test checks only their format.
6. A **Bridge** is a feed someone builds for an entry on a **Wanted List**, in another repository. Once its feed is added it is an ordinary feed: no special label and no separate approval. Reading GitHub releases (github-collector), Telegram (telegram-bridge) and websites (website-bridge) all move to their own repositories; their specs stay here, `ready-for-human`, until the maintainer moves them.
7. Contributor pull-request checks read only public data: the live **Aggregate Repo**, the feed and our published files.
8. "Not updated since <date>" uses the last day the feed could still be read, the newest across a **Source**'s feeds; a `304` counts as a good read.

**State and the Backend**
9. The private data repository is called the **Backend** in docs. Its name is the repository secret `BACKEND_REPO` (a secret, so Actions masks the name in public logs), never written into code or docs.
10. Actions' `hosts.json` and avatars live in the **Backend**, and "ours wins" on merge; a local seed never uploads or downloads them.
11. One list of state files, each with its merge rule, is built by private-state/03; later steps add their files to it. private-state/05 lands before entry-archive/03.
12. Docs describe the **Backend** only once it is in use (private-state/04). The ADR can land first.
13. Filling the **Backend**: copy all of `_state` from `publish` first, so **Variant IDs** and real-ID choices carry over exactly; then run the re-read.

**Archive and inspection**
14. The **Entry** archive is keyed by **Facts key**, keeping the newest real URL.
15. Inspection, pruning and seed cover every **Entry** that will be published (**Aggregate Repo**, archive and feeds), not only the **Aggregate Repo**'s. private-state/07 archives only records no published **Entry** points to.
16. Without a feed list order, **Sources** are sorted by slug; Source Files stay byte-identical, and only the order of **Sources** in `index.json` may change.

**IPA re-read**
17. `FACTS_VERSION` stays 1 until ipa-reread 10 and 11 have both landed; tests inject the version.
18. Every version 2 record carries `appStore`, `null` when there is no `iTunesMetadata.plist` or it is broken. It is read on every IPA. A version 1 record, `appStore: null` and `genreId: null` all mean "no genre".
19. Facts Summary: no Extensions line when there are none; unchecked builds get the ⚠ line and a "Partly verified" footer; the bundle ID note names *Settings → Advanced → User Customizations → Bundle Identifier Check* and does not say other Stores need a change.
20. ~~Maker patches are found automatically~~ Replaced by decision 29: no maker-patch rule for now. The design (`tweak-overrides.json` with `ignore`/`include` maps, by file name or `sha256:<hash>`, kept out of `config.json`) waits in ipa-reread 20.
21. Tweak names, categories and descriptions are automatic; nothing waits on the maintainer to fill a file.

**Categories**
22. Source Files get one of AltStore's eight categories, by the genre table as written. The facts store and the website keep Apple's original genre and subgenres. An **App**'s genre is looked up across all **Sources**, by real bundle ID.

**Website (on hold)**
23. website-framework, website-features and source-categories/02 are back to `needs-triage`, on hold. To discuss when the website is picked up: the redesign, the prototype, the "nothing inline" security rule against Astro islands, and a filter for GitHub **Sources**.

**Dropped**
24. per-source-files keeps only step 01 (`variant-overrides.json`); `sources.json` stays one file, the maintainer's list for the **Aggregate Repo**.
25. contributing drops requested **Sources** (03), open feeds and **Bridges** (04) and open GitHub (05).
26. Ticket format stays as it is (files may be named); every ready ticket has testable acceptance and its `docs/design.md` update.

**After the sample read (ipa-reread 02, 2026-12-27)**
27. The facts store keeps less and is split: `tweakFiles` holds every `.dylib` plus the `Root.plist` and English `.strings` of a tweak's own bundle (about 43 MB instead of 109 MB), and the store becomes a folder of 16 files chosen by a hash of the **Facts key** (ipa-reread 21), so no file nears GitHub's 100 MiB limit.
28. The Features line stays. It comes from a tweak's own bundle: `Root.plist` labels when there is one, otherwise the feature names in its English `.strings`.
29. No maker-patch rule for now; ipa-reread 20 is on hold, and every main tweak is listed.
30. `iTunesMetadata.plist` is still read on every IPA, although almost no IPA has one.
31. The main program is read up to 32 KB.
32. Private feed URLs arrive by email to the address on the maintainer's GitHub profile.
33. A GitHub-release **Entry** goes to its **Developer Source** even when a feed listed it first: *Classify* checks the **Developer Source** step before `sourceSlug` (2026-12-27).

## Future ideas (no spec yet)

- **App Store lookup by bundle ID.** Apple's public JSON lookup returns an app's genre, developer and App Store ID from its bundle ID. It could fill categories, developer pages and App Store link search, which the IPAs almost never can (decision 30). It is a new input, so the boundary rule would need a small change first.

## Comments

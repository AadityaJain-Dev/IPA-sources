# Closed: built or rejected

Check here before proposing a feature. When a spec or ticket is built or rejected, delete it and add an entry: what it was, the date, the outcome and the reason. The full text stays in git history.

## Built

- **Source splitter** (spec and tickets 01–10), 2026-12-22. One **Source File** per **Source**, IPA facts, **Variants**, the daily workflow and hosting at `ipa-sources.aadityajain.dev`. The spec is now the design record, [docs/design.md](../docs/design.md). Tickets 01–09 were removed in commit `df70d85`; ticket 10 (workflow and first deploy) on 2026-12-22.
- **Index page redesign** (spec and tickets 01–03), 2026-12-22. Light-theme page with filters, sorting, hand-set **Trust Levels** and self-hosted **Developer Source** icons. The behaviour is in [docs/design.md](../docs/design.md).
- **Source icons** (spec and tickets 01–04), 2026-12-22. Each **Source** shows its own current picture, `iconFrom` in `sources.json` records where it came from, and `npm run icons:check` reports upstream changes. The behaviour is in [docs/design.md](../docs/design.md).
- **Seed merges the publish branch's facts first** (spec and ticket 01), 2026-12-26. `npm run seed` now merges `_state/ipa-facts.jsonl` from `publish` on every run, with a 30 s timeout, and `--no-download` skips it, so a seed never re-reads an IPA that `publish` already has. The behaviour is in [docs/design.md](../docs/design.md) *Local seed run*.
- **Token monitor** (spec and tickets 01–03), 2026-12-26. An hourly workflow, `token-monitor.yml`, and the `token-check` command log every change of the `<token>` in `fastsign.dev/d/<token>/…` links to `token-log.jsonl` on the `token-log` branch, with a one-byte `GET` on the previous token. The behaviour is in [docs/design.md](../docs/design.md). Deliberately left open, to decide after one or two weeks of log data: whether old tokens stop working, whether a token change should trigger `publish.yml`, and whether stores cache Source Files for longer than the token lives.

## Rejected

- **Matching apps whose bundle ID was changed to the App Store**, 2026-12-28. No ID in an IPA survives every mod. The Aggregate Repo's bundle ID and matching by program name and frameworks would recover about 60 of 1,467 unmatched builds, with some wrong matches. Skipped as too small a gain.

## Rewritten

- **own-collection, direct-sources, website-scraping and contributed-sources**, 2026-12-22. Written at different times, they repeated one pipeline section three times, designed the Feed **Collector** twice, disagreed on where upstreams are declared, kept old **Entries** two ways and left content decisions open that another had settled. Rewritten into nine specs with small steps, listed in the [roadmap](roadmap.md):
  - own-collection → [entry-archive](entry-archive/spec.md) (part 1), [feed-collector](feed-collector/spec.md) (part 2), [telegram-bridge](telegram-bridge/spec.md) (part 3, now a separate project), [leave-aggregate-repo](leave-aggregate-repo/spec.md) (part 4)
  - direct-sources → [github-collector](github-collector/spec.md) (part 1), [feed-collector](feed-collector/spec.md) (part 2)
  - website-scraping → [website-bridge](website-bridge/spec.md) (now a separate project)
  - contributed-sources → [contributing](contributing/spec.md), per-source-files (closed 2026-12-28, see *Built in wave 7*)
  - the shared "How it plugs into the pipeline" section → [collect-step](collect-step/spec.md)

## Built in wave 1 (2026-12-27)

Tickets deleted once merged; the behaviour is in [docs/design.md](../docs/design.md).

- **private-state 01–03**: ADR-0005 (private **Backend**, public code); `--state` for `build` and `seed`, refusing a build whose state folder lost `variants.json`; the state-file list with merge rules, `pullState`/`pushState` and `state-push`.
- **ipa-reread 02**: a sample of 50 IPAs measured the re-read (about 11 hours; numbers in the spec's comments) and led to roadmap decisions 27–31.
- **ipa-reread 03**: the **Facts version**, still 1; a seed re-reads records below the current version.
- **ipa-reread 05, 07, 08, 09, 19**: standalone modules for the re-read, not wired in yet: Mach-O parser, CgBI PNG converter, extension point labels, the `iTunesMetadata.plist` allowlist, and `readZipEntry`.

## Built in wave 2 (2026-12-27)

Tickets deleted once merged; the behaviour is in [docs/design.md](../docs/design.md).

- **private-state 04 and 06**: the daily workflow keeps the state in the **Backend** and `publish` no longer holds `_state/`. The maintainer copied `_state` into the Backend; the first run there kept all 4,968 **Variant IDs**.
- **ipa-reread 01**: the new **Facts Summary** layout (warnings first, one iOS line, the changed-bundle-ID note for AltStore and SideStore).
- **ipa-reread 04**: version 2 file-list and Info.plist facts (frameworks, bundles, **Tweak Files**, display name, icons, capabilities, permission keys), stored with no new request; `FACTS_VERSION` still 1.
- **ipa-reread 06**: `.strings` and settings-label readers for the Features line, not wired in yet.
- **ipa-reread 21**: the facts store is the folder `ipa-facts/` of 16 files; the old single file migrates itself and is `retired` in the state-file list.

## Built in wave 3 (2026-12-27)

Tickets deleted once merged; the behaviour is in [docs/design.md](../docs/design.md).

- **private-state 05**: `seed`, `seed:upload` and `seed:download` work through a clone of the **Backend** in `.cache/backend`, named by `BACKEND_REPO` in the environment or `.env`; nothing writes `_state/` to `publish` again.
- **private-state 07**: facts records no published **Entry** points to for 30 days move to `ipa-facts-archive/` (16 files like the store, because the archive only grows) and come back when listed again.
- **ipa-reread 10 and 11**: each read keeps `main` (the first 32 KB of the main program) and `appStore` (allowlisted `iTunesMetadata.plist` keys, no personal data). `FACTS_VERSION` is now 2.
- **collect-step 06**: one set of host rules in `src/polite-fetch.js`, used by inspection and by the new `get` that feeds will use.

## Built in wave 4 (2026-12-27)

Tickets deleted once merged; the behaviour is in [docs/design.md](../docs/design.md).

- **ipa-reread 12**: the pass runner (`src/passes.js`): each distinct key read once, sharing the IPA reads' host queues and backoff, with pass stores merged by the `newer` rule. No pass is registered yet.
- **collect-step 01**: ADR-0004 (read-only JSON) and the glossary terms **Backend**, **Bridge**, **Collector**, **Upstream**, **Wanted List**.
- **collect-step 02**: `feeds.json` (empty) and `src/feeds.js` with the slug rules; nothing reads feeds yet.
- **feed-collector 01**: `parseFeed` turns one AltStore feed (both shapes) into **Entries** and counted skips, never quoting the feed.
- **entry-archive 01**: the **Entry** archive store, `entry-archive/` in 16 files keyed by **Facts key**, with its own `entries` merge rule; nothing publishes from it yet.

## Built in wave 5 (2026-12-27)

Tickets deleted once merged; the behaviour is in [docs/design.md](../docs/design.md).

- **ipa-reread 13–16**: the four passes, each read once per distinct key into its store in the **Backend**: tweak `.dylib` files (`tweak-files.jsonl`), **Settings Bundle** names (`settings-bundles.jsonl`; a build with no tweak library gets none), extension types (`extension-types.json`), and one converted icon per **App** (`app-icons.json` and `app-icons/`, used only when an **Entry** gives no icon).
- **Decision 33** recorded in ADR-0004: GitHub releases stay in their **Developer Source** even when a feed lists them first.

## Built in wave 6 (2026-12-27)

Tickets deleted once merged; the behaviour is in [docs/design.md](../docs/design.md).

- **ipa-reread 18**: the **Facts Summary** shows main tweaks with versions, "Tweak updated", a Features line and extension types, from the version 2 facts and the pass stores (`src/summary-facts.js`). Builds without them keep the step 01 layout. To check after the re-read: "Tweak updated" on re-signed copies, developer credits among Features, the labels "Lock Screen camera" and "AR viewer".
- **ipa-reread 22**: `seed --part i/n` and `seed:upload --part i/n` split the seed across computers by the SHA-1 of the **Facts key** and pass key, in two rounds plus a whole seed for leftovers (README *Running the seed*). Where builds under one key differ, a split seed can keep an older build's tweak names or icon.

## Built in wave 7 (2026-12-28)

- **shared-bundle-ids** (spec and ticket 01): the stored app icons are keyed by bundle ID and **Fingerprint** and named `<crc32>-<size>.png`, so each tweak has its own, and the run report counts **Shared Bundle IDs**. The behaviour is in [docs/design.md](../docs/design.md). Rejected: keying by the icon's CRC32 alone, which needs a new **Facts version** and another full read. Known gap: builds of one tweak with different icons share the newest build's.
- **ipa-reread 23**: a host that answered earlier in the run is skipped for the rest of that run only, with nothing written to `hosts.json`; a host that never answered keeps the 7-day rule. "Answered" is a finished read or any HTTP status. The run report lists every host skipped this run.
- **ipa-reread 24**: the **Facts Summary** shows Tweaks, Bundle ID (the IPA's real one) and the iOS line with the App ID count. The Features, Tweak updated and Extensions lines are gone; their passes still run and keep their data. The filter that kept emails, links and handles out of feature names went with them: anything that shows feature names again must filter them first.
- **entry-archive 02**: every Entry `repo.json` lists is kept in the Entry archive, and builds upstream drops stay published while their IPA is not `unreadable` (builds listed today keep their "Could not be verified" warning instead). Facts records are pruned only when no known Entry points to them. Open question for later: an archived build whose link dies stays listed, since a read IPA is never requested again.
- **per-source-files 01** (the whole spec): `variantOverrides` lives in `variant-overrides.json`; a `sources.json` that still has the key fails the build. Published output unchanged.
- **contributing 07 and 01**: the Wanted Lists (`wanted/github.json`, `telegram.json`, `websites.json`) with their format test; `CONTRIBUTING.md`, `CONTRIBUTING-AGENTS.md`, six issue forms, the PR template (with a `Breaking for users:` line) and the `test.yml` PR workflow. A Telegram owner may prove ownership with a post in the channel. The issue forms and `test.yml` are checked on GitHub only.

## Built in wave 7, batch 2 (2026-12-28)

Tickets deleted once merged; the behaviour is in [docs/design.md](../docs/design.md).

- **app-store-lookup 01**: the daily run asks Apple's public lookup API about real bundle IDs and keeps the answers in the **Backend**'s `app-store.jsonl` (ADR-0006). Nothing is published yet. The per-run cap limits re-checks only, so new bundle IDs are all looked up the day they appear; after a second 403, 429 or 503 the run asks nothing more. To check after the first real run: it has only met a fake fetch.
- **store-fields 01**: an app with no **Entry** tint gets one from its newest build's stored icon (`src/tint.js`). Interlaced PNGs get none. Tried on older local state, not on the live **Backend**'s records.
- **contributing 02**: `npm run source:check` checks one feed against public data only, and `test.yml` runs it for each added or changed public line in `feeds.json`. A slug unlike the feed's name only warns. The CI step is checked on GitHub only.
- **leave-aggregate-repo 03**: the 14 Telegram **Sources** are on `wanted/telegram.json`, with the handle taken from each **Source**'s `website` (some differ from the `match` value).

## Built in wave 7, batch 3 (2026-12-28)

Tickets deleted once merged; the behaviour is in [docs/design.md](../docs/design.md).

- **collect-step 03**: `src/collect.js` runs the **Collectors**, with the **Aggregate Repo** as the only one; `build` and `seed` both use it, and output is unchanged (`test/slow/collect-snapshot.test.js`; `UPDATE_SNAPSHOT=1` rewrites it). Not run against the real **Aggregate Repo** or **Backend**.
- **store-fields 02** (the last of the spec): every **Source File** has a generated `description`, and a `tintColor` unless its icon is a JPEG or a `sources.json` `iconURL`. Tried on fixtures only, not in a **Store**.

## Built in wave 7, batch 4 (2026-12-28)

Tickets deleted once merged; the behaviour is in [docs/design.md](../docs/design.md).

- **collect-step 04**: inputs are merged by **Facts key**, a feed's copy winning; a feed in `feeds.json` names a **Source**, and `sourceSlug` is set only when the archive first adds an **Entry**. With no feeds yet, only the order of **Sources** in `index.json` changes.
- **entry-archive 03** (the last of the spec): `seed` inspects archive-only **Entries** too; the archive was already carried to and from the **Backend**. `seed:upload` can refuse, without `--force`, until a seed has tried them.
- **source-categories 01**: `category` is one of the eight Store values, from the App Store genre or the **Entry**'s own, else absent (`src/category.js`). Unknown **Entry** values become `other` and are counted in the run report; an app nothing categorises has none.
- **app-store-lookup 02** (the last of the spec): an app without screenshots gets the App Store's iPhone ones. An app the store stopped returning keeps them. Estimated 7 to 13 MB more in the publish folder, not measured.

## Built in wave 7, batch 5 (2026-12-28)

Tickets deleted once merged; the behaviour is in [docs/design.md](../docs/design.md).

- **collect-step 05** (the last of the spec): a feed that fails or shrinks too far keeps its **Entries** published and the run goes on; each input's last good read is kept in the **Backend**'s `upstreams.json`.
- **feed-collector 03**: the first feeds are listed: AppTesters, CyPwn, Neoncat-OG and iTorrent, with 338 new IPA URLs. CyPwn answered GitHub's runner with HTTP 403 once; it stays on watch for at least three publish runs. driftywinds is left out, because its entries are mostly in the `ramramzz` Source.
- **feed-collector 02**: public feeds in `feeds.json` are read, one **Collector** each. A feed gives up on 403, 429 and 503 after about 5 minutes, and `%40` in GitHub release links is read as `@`. No feed is listed yet, and no real feed host has been asked.
- **contributing 06** (the last of the spec): `index.json` has `lastRead` per **Source**, and the page says "Not updated since" after 14 days. The **Aggregate Repo** counts too, for an **Entry** it still lists (changed 2026-12-28); the note was not checked in a browser.

## Moved out (2026-12-28)

- **BariStore fixes** (merged app fields, source icons, older versions). The specs and GitHub issue texts moved to the maintainer's BariStore fork, in `.scratch/ipa-sources-fixes/` (ignored by git there), because the work happens in that repository. The Store comparison stays in [docs/store-compatibility.md](../docs/store-compatibility.md).

## Done by the maintainer (2026-12-28)

- **ipa-reread 17**: the re-read ran on two computers and was uploaded to the **Backend**. Totals: 16,569 IPAs at facts version 2; 1 with `iTunesMetadata.plist`; 266 settings bundles; 7,737 tweak-file keys; 3,267 app icons (362 MB). No **Variant ID** changed. `blatantsPatch.dylib` is the "blatants" Telegram group's patch library, in 8,269 builds; it stays in the **Fingerprint**, since removing it would regroup **Variants**. The maker-patch review moved to ipa-reread 20.

## Dropped in triage (2026-12-27)

Removed when every spec was triaged; the decisions are in the [roadmap](roadmap.md) *Triage decisions*.

- **Per-Source files in `sources/`** (per-source-files ticket 02). Contributors add a feed as one line in `feeds.json`, so clash-free "add a Source" pull requests no longer need one file per **Source**. `sources.json` stays one file, the maintainer's list for the **Aggregate Repo**. Step 01 (`variant-overrides.json`) stays.
- **Contributors adding GitHub repositories, Telegram channels or websites** (contributing tickets 03 requested Sources, 04 open feeds and Bridges, 05 open GitHub). Contributors submit only an AltStore-format feed; everything else goes on a **Wanted List** for someone to build a **Bridge** in another repository.
- **`upstreams/<id>.json` and the `github`, `telegram` and `website` Upstream kinds** (collect-step ticket 02 *upstream files*, feed-collector ticket 04 *bridges*, leave-aggregate-repo ticket 03 *telegram upstreams*). Replaced by `feeds.json`, private feeds in the **Backend**'s `bridges.json`, and `wanted/telegram.json`.
- **Reading GitHub releases in this repository** (github-collector). It becomes a separate project, a **Bridge** that publishes a feed; the spec stays here, `ready-for-human`, until it is moved. Its old ticket 04 (*seventeen apps*) became 04 *publish the feed*.
- **A Bridge approval list and the "File mirrored by" / "Listed by" labels.** A submitted **Bridge** is an ordinary feed.
- **A maintainer-written `tweaks.json`.** Tweak names, categories and descriptions are automatic; `tweak-overrides.json` only corrects them.

## Rejected

Decisions made while building, with details in [docs/design.md](../docs/design.md):

- **Rewriting the `publish` history without `_state`** (private-state 08), 2026-12-28. The state files of 2026-12-22 to 27 stay readable in that branch's history. They come from public files, and rewriting would lose the day-by-day history of the published files.
- **Reading LZMA-packed zip entries** (zip method 14), 2026-12-28. Node has no LZMA decoder, so this needs a new package or our own decoder. After the re-read, 44 of 16,588 IPAs have an LZMA-packed `Info.plist` (published as unchecked, with a note), and about 60 tweak-file keys, mostly TrollStore and TrollFools builds, fail for the same reason. Accepted as a known limit for now.

- **Filtering by age, iOS version or device.** Builds are labelled, not dropped.
- **Minified Source Files.** Pretty-printed JSON is only about 6% larger after gzip.
- **Per-device Source Files** (separate iPhone-only or iPad files), 2026-12-22. Only 28 of 18,151 read builds (0.15%) lack iPhone support, and those are already labelled "(iPad)" or "(Apple TV)" and marked "Not made for iPhone". Too few to justify extra files.
- **`appPermissions` in Source Files**, 2026-12-27. AltStore's install check wants every entitlement and permission key of the IPA listed, but entitlements sit in the code signature inside the whole compressed main program. Reading it was judged not worth the download, and without entitlements AltStore's undeclared-permissions alert stays anyway. An empty usage description would also make AltStore and SideStore reject the whole **Source File**. The permission keys are still collected as internal data for the website. Survey: [docs/store-compatibility.md](../docs/store-compatibility.md).

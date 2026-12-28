# Source splitter: one Source File per Source, published daily

The spec of the agreed behaviour: keep it in step with the code. Vocabulary: [GLOSSARY.md](../GLOSSARY.md). Why the big decisions went the way they did: [docs/adr/](adr/). Data facts: [aggregate-repo.md](aggregate-repo.md) and [store-compatibility.md](store-compatibility.md).

## Goal

Split the **Aggregate Repo** (`https://fastsign.dev/repo.json`) and the added feeds into one **Source File** per **Source**, so each **Store** shows the real **Source** name and a person adds only the **Sources** they trust. Each build's description gets facts verified from its IPA. It must work in AltStore, SideStore, Feather, Ksign, BariStore and FlareStore, and stay harmless for ESign/Scarlet-style readers.

## Non-goals (decided)

- **Entries** come only from the **Aggregate Repo** and AltStore-format feeds ([ADR-0004](adr/0004-read-only-json.md)). This repository never hosts an IPA (so no takedown notices land on it), scrapes a website, reads GitHub releases or runs a Telegram client.
- No filtering by age, iOS version or device. Everything is kept and labelled.
- No per-device **Source Files** ([closed](../.scratch/closed.md)).
- No BariStore-only output: what our files cannot fix there is fixed in BariStore itself (the maintainer files the issue, an agent makes the change in the maintainer's fork).
- No minified output: indented JSON costs little after gzip.
- No `appPermissions` in **Source Files**: without entitlements AltStore's alert stays anyway, reading them needs the whole main program, and an empty usage description makes AltStore and SideStore reject the whole file. Permission keys are still collected for the website ([closed](../.scratch/closed.md), [store-compatibility.md](store-compatibility.md)).

## Pipeline (one run)

1. **Collect.** Each **Collector** gives one result per input. There is the **Aggregate Repo**'s, which runs first, then the **Feed Collector**, one per public feed in `feeds.json`, in slug order. `build` and `seed` run both. Their **Entries** are merged into one list in that order, each input in its own order. The raw `repo.json` is kept only as a workflow artifact (14 days), never in git.
   - **Merge**: **Entries** that two inputs list with one **Facts key** are one (never compared by raw URL). A feed's copy wins over the **Aggregate Repo**'s; between feeds, the slug that sorts first. The URL kept is the **Aggregate Repo**'s where it lists the file (its fastsign token is the newest). One input's own **Entries** are never merged.
   - **Feed sanity check**: a feed fails for the run when its **Collector** throws, returns an error or no list, or gives fewer than `minEntryRatio` of its `count` in `upstreams.json`. A failed feed never stops the run: its **Entries** stay published from the **Entry** archive, its `upstreams.json` record stays, and its **Source** keeps the published name and website. HTTP 304 (`notModified`) is a good read that keeps the previous `count`. Only the **Aggregate Repo**'s failure stops publishing.
   - **Feed Collector**: one `GET` per feed per run (see *Budget and politeness*), parsed as below. Private feeds are not read yet. It sends `If-None-Match` / `If-Modified-Since` only when the **Entry** archive holds lines for the feed, so a 304 has something to list: the archived lines whose `from` names the feed and that were listed at or after its last good read, in their saved positions, with that read's `identifier`. Its **Entries** are cleaned by step 3. It fails, with a line in the run report, when the feed is over 40 MB, is not HTTPS or has a login in its URL, redirects somewhere not followed, answers with an error, does not parse, has no version with an HTTPS `downloadURL`, or repeats the `identifier` of an earlier feed in slug order (one that answers 304 or fails today counts with its last good read's).
   - **Parsing**: one **Entry** per version, in feed order, in the **Aggregate Repo**'s shape. An app without a `versions` list is read from its flat fields; no format has code of its own. In the path of a GitHub release link `%40` becomes `@`, so the **Facts key** matches the **Aggregate Repo**'s; other links are kept as written. A feed is untrusted: only the AltStore fields a **Source File** uses are copied (not `appPermissions` or `marketplaceID`), with types checked, lengths and counts capped and links http(s). Errors never quote the feed, so a private URL cannot reach a log.
   - **Aggregate Repo sanity check**: stop without publishing if the download fails, the JSON is invalid, `apps` is missing, or the **Entry** count of `repo.json` itself is below `minEntryRatio` (0.5) of the previous run's, taken from the published `index.json`. Yesterday's files stay live.
2. **Keep** every listed **Entry** in the **Entry** archive (format under *Code and tests*), as it came after the merge, with `from`: each input that listed it and its position there. A line made for the first time gets `sourceSlug`, the slug of the first feed that listed it; an existing line never gets one later. Of two **Entries** with one **Facts key**, the first is kept.
3. **Clean** every **Entry**, listed and archived alike, so a changed rule applies to old lines too: drop the aggregator's promo line (`stripDescriptionPatterns`), the top-level `news`, and **Entries** of an excluded origin.
4. **Inspect IPAs** without saved facts, within the budget, then run the **passes** (see *IPA inspection*), for every **Entry** the build knows: listed and archived, `unreadable` ones included, none of an excluded origin. Then look up the real bundle IDs (see *App Store lookup*).
5. **Classify** each published **Entry** into a **Source**, the first that fits: a `sources.json` rule for its **Download Origin**; a **Developer Source**, for a GitHub release; the feed of its `sourceSlug`; **Unclassified** (also for a `sourceSlug` no longer in `feeds.json`, counted in the report). Only `sourceSlug` is stored, so a new rule can move an archived **Entry**.
6. **Group** each **Source**'s **Entries** into **Apps** and **Variants** and give each its **Variant ID** (see *Variants*).
7. **Build** each **Source File**, `index.json`, `index.html` and the run report.
8. **Save** the state to the **Backend**, then **publish** to the `publish` branch: commit only if something changed, keeping history.

**What is published**, none of it from an excluded origin:

- every **Entry** `repo.json` or a feed lists today, whatever its IPA's state (`unreadable` carries a warning)
- every archived **Entry** no longer listed, while its IPA is not `unreadable`. A build stays in its **Source File** as long as its IPA downloads; a good weekly recheck brings an `unreadable` one back.

Listed **Entries** go to cleaning, classification and grouping first, in input order, then archive-only ones in **Facts key** order, so ties resolve as without the archive.

## Sources

- **`sources.json`** on `main`, maintained by a human. One record per **Source**:
  - `slug`: written once and **never changed**: it is part of the published URL and `identifier`
  - `name`: the display name in **Stores**
  - `kind`: `telegram`, `repository` or `website`
  - `match`: **Download Origin** rules: `{ "telegram": "<handle>" }` (`fastsign.dev/d/<token>/<handle>/…`), `{ "github": "<owner>/<repo>" }` (`github.com/<owner>/<repo>/…`) or `{ "host": "<host>" }`
  - optional `iconURL` (replaces the published icon), `iconFrom` (see *Source icons*) and `website` (default: `t.me/<handle>` or the GitHub repository)
- Telegram **Sources** depend on fastsign's proxy, so their channels are on `wanted/telegram.json`.
- **Sources named by feeds**: a `feeds.json` slug missing from `sources.json` gets `name` from the feed (else the previous `index.json`'s, else the slug), `website` if it has one, `kind: "repository"` and, unless private, `iconFrom: { "catalog": <feed URL> }`. With no **Entries** it gets no **Source File** (one already published is written again) and the report names it.
- `sourceSlug` is set once, when an **Entry** is first archived. An **Entry** first seen through the **Aggregate Repo** has none, so it never moves to a feed's **Source** later.
- **Order**: named **Sources** (both files) by slug, then **Developer Sources** by name, then **Unclassified**.
- **Developer Sources** (made by the build) take **Entries** that match no rule and link to GitHub releases:
  - one per GitHub owner, case-insensitive; `slug` `github-<owner>`, lowercase, other than `a–z`/`0–9` turned into `-`. The prefix `github-` is reserved.
  - `name`: the most common `developerName` of the owner's **Entries** (tie: first seen), else the owner. If it doesn't look like the owner (neither holds the first four letters of the other, ignoring case, accents and punctuation), or two **Developer Sources** share a name, the owner is added in brackets: "osy (utmapp)". The name follows the data; the slug never changes.
  - `kind` `developer`, `website` `https://github.com/<owner>`, icon: a copy of the owner's avatar
  - a `sources.json` rule always wins. **Never move published Entries**: don't add a rule that moves them into a named **Source**; a better name is a display-name change, never a new slug.
  - an owner whose repositories appear in the `github` rules of exactly one **Source** goes to that **Source**; an owner shared by two gets a **Developer Source**
  - one listed in the previous `index.json` is written again even with no **Entries**, so a published file never vanishes
- **Unclassified** (slug `unclassified`): unmatched non-GitHub **Entries**, on shared hosts that can't tell who uploaded a file. Their origins are listed in the report and do not fail the run.
- **Excluded origins** (`excludedOrigins`) are not published at all, not even as **Unclassified**, and their IPAs are not read. Today `host:fastsign.dev`, the aggregator's own app: a deliberate one-off exception to "a published identity never changes" and to "no filtering".

## Feeds

Contributors add an AltStore-format feed with one line in **`feeds.json`**, by pull request:

```json
{
  "apptesters-ipa-repo": "https://repository.apptesters.org/",
  "some-bridge": "private"
}
```

- An object of **Source** slug → value, sorted by slug in plain character order.
- A value is an HTTPS feed URL, or `"private"` when the URL is in `bridges.json` in the **Backend** under the same slug. A private URL never appears in this repository, the report, logs or `index.json`.
- A slug `sources.json` has means "this feed is read for that **Source**". A **Source** the **Aggregate Repo** already carries keeps its slug.
- A published slug is never renamed.

`src/feeds.js` refuses, naming the line and slug: broken JSON or a non-object; a slug listed twice (checked in the raw text) or out of order; a value that is neither an HTTPS URL nor `"private"`; a URL with a login; the same URL twice, or the **Aggregate Repo**'s (compared without fragment); and a slug breaking a slug rule.

**Slug rules**: lowercase letters, digits and single dashes, 3 to 40 characters; not only the generic words `repo`, `ipa`, `ipas`, `source`, `store`, `library`; not `unclassified` or `github-…`. A suggested slug is the feed's `name` with accents folded, apostrophes dropped, other characters turned into dashes, cut at a dash to 40. The rules needing the feed or published files are checked by *source:check*.

## Wanted Lists

What has no feed is listed in **`wanted/`**, so someone can build a **Bridge** for it in another repository ([ADR-0004](adr/0004-read-only-json.md)). Anyone may add by pull request.

| File | What it lists | One entry |
|---|---|---|
| `wanted/github.json` | GitHub repositories that publish IPAs | `owner/repo` |
| `wanted/telegram.json` | Telegram channels | the handle alone (5 to 32 letters, digits or `_`, starting with a letter): no `@`, no link |
| `wanted/websites.json` | websites with IPA downloads | host and optional path, every `.` written `(dot)`, no scheme, so it is never a working link |

- A JSON array of strings in `Array.prototype.sort()` order, no duplicates ignoring case, one a line, 2-space indent, final newline. A test checks only this format.
- The build never reads them and nothing here fetches what they name.
- An entry stays after a **Bridge** covers it; the maintainer may remove one that has a feed in `feeds.json`.

## Contributing

Anyone may contribute by GitHub issue or pull request, under GPL-3.0, with no agreement to sign. A pull request adds a feed (one line in `feeds.json`; nothing else adds a **Source**), adds to a **Wanted List**, or changes code or docs. The guides are [CONTRIBUTING.md](../CONTRIBUTING.md) and [CONTRIBUTING-AGENTS.md](../CONTRIBUTING-AGENTS.md); they describe only what is built, so update them when what a contributor can do changes. Issue forms are in `.github/ISSUE_TEMPLATE/` (blank issues off); a private feed's URL goes in none of them, it is emailed to the maintainer.

### source:check

`npm run source:check -- <feed URL> [--slug <slug>]` checks one feed before it is added and prints a Markdown report for the pull request. Exit 1 on any failure; a network failure is reported as one, never as a pass. It reads only public data and writes nothing: the **Aggregate Repo**, the feed, the published `index.json` and **Source Files**, the other public feeds (for their `identifier`) and up to 3 IPAs; never `.cache/`, the **Backend** or a token. Requests go one at a time, politely, over HTTPS; a host answering 403, 429 or 503 is not asked again. Feed text is escaped and cut to one line.

A `feeds.json` line with the same slug and URL is the one being added, not a duplicate. It fails when:

- the URL is not HTTPS, is the **Aggregate Repo**'s, or is listed under another slug
- the `identifier` is that of another listed public feed (an unreadable one is a warning)
- the host's `robots.txt` disallows the feed; it is a web page (bot check, login, landing page); it does not parse or has no version with an HTTPS `downloadURL`
- the slug breaks a slug rule, or belongs to a private feed
- the slug is in `sources.json` and no **Entry**'s origin matches that **Source**, or more match another
- more than half the **Entries** are of another named **Source**: that one keeps its slug
- none of the first 3 download URLs (`bytes=0-3`) starts like a zip

Without `--slug` it suggests one, or names the existing slug when most **Entries** are of one **Source**. It warns about a slug unlike the name and about apps the build's validation would drop. It counts where **Entries** would land (published ones stay; a new one goes where the **Aggregate Repo**'s copy goes, else by origin, else to the feed's slug), and warns when **Entries** land in the feed's slug and `trust.json` does not rate it. Over 1,000 unread download URLs means the feed needs a seed.

`--changed <file>` takes `feeds.json` as it was before and checks each added or changed public line (private ones are skipped with a note); `test.yml` uses it.

## Trust Levels

- `trust.json`, maintained by the maintainer: keyed by slug, `{ "level": "trusted", "reason": "…" }`.
- `level`, best first: `verified` (the developer's own host), `trusted`, `standard`, `unverified` (little reviewed), `caution` (known problems). Any level may give a one-line `reason`; `caution` must.
- A **Developer Source** not listed is `verified`, with the reason "The developer's own GitHub releases."; a listed one (a re-host, say) takes its listed level. Any other **Source** not listed is `standard`. Levels are never computed from what a **Source** publishes. Reviewed **Sources** are listed explicitly, even at `standard`; **Unclassified** is listed too.
- A missing or unknown level, a `caution` without a reason, or a reason that is not one non-blank line stops the build before the site is written. A listed slug matching no **Source** is named in the report, and so is each **Source** other than a **Developer Source** that `trust.json` does not rate.

## Source icons

Each **Source File** has its own icon, never the **Aggregate Repo**'s.

- `icons/<slug>.png|jpg` is a saved copy of the picture the **Source** shows itself, served from `<baseURL>/icons/`, replaced only by hand (a change might be a rebrand or a takeover). Nothing is hotlinked.
- The picture is the first of these that exists as PNG or JPEG: (1) the catalog file's `iconURL`, else `META.repoIcon`; (2) the Telegram channel photo, or the project's own logo or app icon; (3) the GitHub owner's avatar, unless it is the default pattern; (4) a generated tile.
- A saved icon records its origin in `sources.json` `iconFrom`, exactly one of `{ "catalog": "<https URL>" }`, `{ "telegram": "<handle>" }` (the `og:image` of `t.me/<handle>`), `{ "image": "<https URL>" }` or `{ "github": "<owner>" }` (`github.com/<owner>.png?size=256`). A public-feed-only **Source** has the feed's catalog; a saved icon is optional. The build downloads nothing because of `iconFrom`; a malformed one is a config error, and a test checks that icons and `iconFrom` match.
- `npm run icons:check` runs locally, never on Actions, and changes nothing in `icons/`. It compares each current picture's SHA-256 with the saved one and prints `same`, `changed`, `unreachable` or `no iconFrom`; changed pictures go to `.cache/icons-check/`. Exit 1 on `changed` or `no iconFrom`. Requests are polite, HTTPS only and size-capped; downloads are hashed and saved, never decoded or run.
- **Developer Source avatars** are downloaded by the build (the owner's GitHub avatar), cached in `avatars/` with dates in `avatars.json`, published in `site/icons/`, and refreshed after 7 days. A failed download keeps the cached copy. Redirects only to `github.com` or `*.githubusercontent.com` over HTTPS. Only a whole PNG or JPEG, 16 to 1024 px a side and at most 1 MB, is kept. Downloads are one at a time; after a 403, 429 or 503, or 5 failures in a row, the rest wait for the next run.
- A **Source** with no picture gets a generated 256×256 tile: its initial on a colour picked from its slug.
- Download links and app icons point where the input points. Only an **Entry** without an icon gets one read from its IPA (see *App icons pass*).

## IPA inspection

The IPA is the only trustworthy record of a build. It is a zip with its file list at the end, read with HTTP range requests. Per download URL:

1. `HEAD` gives the real size and, from `Last-Modified`, `lastModified`. GitHub needs explicit ranges (`bytes=a-b`; suffix ranges get 501). A host that ignores ranges is read in full up to 100 MB, else the IPA is failed.
2. Read the last 128 KB, find the end-of-central-directory record (ZIP64 included), then the central directory.
3. From the file list:
   - **extensions**: `Payload/*.app/PlugIns/*.appex` and `Extensions/*.appex` (count and names)
   - `libraries` (used by the **Fingerprint**): `Payload/*.app/*.dylib` and `Payload/*.app/Frameworks/*.dylib`, excluding `libswift*`
   - `frameworks` (`Frameworks/*.framework`) and `bundles` (`*.bundle` directly in the app folder) names
   - `tweakFiles` (**Tweak Files**: `path`, `crc32`, `size`): every `.dylib` anywhere in the app except `libswift*`, plus `Root.plist` and the `.strings` files of `en.lproj` or `Base.lproj` from a tweak's own bundle (a `*.bundle` holding a `Root.plist` or named like one of those dylibs, ignoring case; never Apple's `Settings.bundle` or anything in a `.framework`)
   - `hasITunesMetadata`: `iTunesMetadata.plist` at the zip's root
   - `packedAt`: the newest file time, local with no zone, `null` when no date is real
   - Lists are capped at 1,000 items and names at 1,024 characters.
4. Read and parse `Payload/*.app/Info.plist` (XML or binary): `CFBundleIdentifier` (the real bundle ID), `MinimumOSVersion`, `UIDeviceFamily` (1 iPhone, 2 iPad, 3 Apple TV, 4 Watch, 6 Mac), version and build, `displayName`, `executable`, `iconFiles` (primary icon names), `requiredCapabilities`, `permissions` (names of `NS…UsageDescription` keys, not their texts). Wrong types and over-long values are left out. The plist reader is hardened against untrusted input (caps on size, depth, count and bytes, no loops, linear XML time, no quoting of contents), so a hostile plist fails the IPA instead of hanging the run.
5. Read the start of the main program, at most 32 KB compressed (`MAIN_PROGRAM_CAP`, up to 1 MiB unpacked), and keep `main`: `loads` (load paths without `/System/`, `/usr/lib/` and `libswift*`), `encrypted`, `minOS` (the last two stored, never shown). A program that cannot be read gives `main: { "unread": "<reason>" }` and the record stays `ok`, unless the cause is host trouble. `main` is `null` when Info.plist was not read.
6. Save one record per IPA in the **facts store** (see *Facts store files*), keyed by its **Facts key**: the URL, with the token of a `fastsign.dev/d/<token>/<handle>/<file>` URL replaced by `*`, because it changes about daily. The record keeps the latest real URL. Records sharing a key are combined: `ok` wins; between two `ok`, the higher **Facts version**, then the newer read; else the newer attempt.

Every record carries `factsVersion` (none means 1). The current `FACTS_VERSION` is 2, which adds `main` and `appStore`. The build reads new IPAs at the current version and never re-reads an `ok` one; only `seed` upgrades.

### Facts store files

`ipa-facts/` in the state folder: 16 files `0.jsonl` … `f.jsonl`, one record per line, a record's file being the first hex digit of the SHA-1 of its **Facts key** (so none nears GitHub's 100 MiB limit). Compacting rewrites only changed files.

**The facts archive** (`ipa-facts-archive/`, same layout) receives records no known **Entry** points to, instead of deleting them. A move writes the copy before removing the original, so an interrupted run leaves it in one or both; duplicates become one by the combine rule above. The old single file `ipa-facts.jsonl` is migrated into the folder by whatever opens the store, deleted only after the folder is in place; with both present the folder wins and the file is reported as left over.

**Damaged zips** (some patched IPAs have wrong offsets) are read as far as possible: a shifted file list is found by scanning for the next `PK\1\2` with the expected entry count, and Info.plist is looked for in bytes already fetched. If it isn't found, the record keeps only `HEAD` and file-list facts, with Info.plist fields and `main` `null`. The record is `ok` with a `damaged` note. A header for a different file is never taken for Info.plist. **Unchecked IPAs** (Info.plist compressed with something other than stored or deflate, e.g. LZMA) are `ok` with an `unchecked` note and the same limited facts, and are not retried.

A build counts as verified only when Info.plist gave a bundle ID, so no **Variant ID** is pinned from the JSON's ID for damaged or unchecked builds.

**App Store facts.** `appStore` comes from `iTunesMetadata.plist` (read only when listed, at most 128 KB). The file holds the downloader's Apple ID, name and purchases, so only an allowlist is kept: `itemId`, `softwareVersionBundleId`, `itemName`, `artistName`, `artistId`, `genre`, `genreId`, `subgenres` (at most 16, `genreId` and `genre`) and `releaseDate`, `null` when missing or wrong. The file is never stored, logged or quoted. It is `null` when absent, broken or over the cap; host trouble is not treated as absence.

**Single files** are read with `readZipEntry(name, { maxCompressed, maxBytes, partial })`: one range request (two if the local header's extra field is over 1 KB), stored or deflated only, default caps 8 MB; over a cap is an error, or with `partial` the start of the file. Offsets and sizes are checked against file size and caps, a header for another file is never used, and names match as UTF-8 or latin1. Errors never quote contents, and host trouble counts as in any other request.

### Passes

Things many IPAs share are read once per key by a **pass**, after the IPA reads, in `build` and `seed`: the four below, listed in `PASSES` in `pipeline.js`. A pass has a `name` (budget `passes.<name>.maxPerRun`), a `store` in the state folder, `keys` (every place each key can be read from among published **Entries** with `ok` records, newest first), `read`, and optionally `stale` and `tidy`.

- **Order**: keys without a record first (newest first), then due retries, stale records, due weekly rechecks. An `ok`, non-stale key is done, so a re-run resumes.
- A key is read from its first place; after a failure the next place is tried (at most 8). Unreachable hosts are left out; a key with no other place is held back. An IPA is opened once per pass for all its keys.
- **Budget**: `build` reads at most `maxPerRun` keys per pass; `seed` has no limit; a pass without a budget stops the run. A split seed reads only its part's keys.
- **Politeness** is shared with the IPA reads (queues, delay, backoff, unreachable hosts, offline and graceful stop), each key counting as one request for the delay. When the IPA reads stop early no pass runs, and a stopped pass stops the later ones. An interrupted `build` writes no site.
- **Failures** follow *Failure handling*. A stale record that cannot be re-read keeps its data and only its next try is put off.

#### Pass stores

One record per key: `{ "key", "status": "ok", "checkedAt", …data }`. A failed key has `status`, `reason`, `tries`, `lastTriedAt`, `nextTryAt`, `url`, `checkedAt`. A `.jsonl` store is one record per line, a `.json` store one object keyed by key, both sorted. Records are appended as read (a `.json` store appends to `<file>.journal`, folded in at the next open) and compacted at the end. No record is ever removed (except by a pass's `tidy`).

#### Tweak files pass

`tweakFiles`, store `tweak-files.jsonl`: each distinct tweak `.dylib`.

- **Key** `<crc32>:<size>` from the file list. Files over 64 MiB unpacked are left out; over 32 MiB compressed count as failures. Bytes read must match the key.
- **Record**: `sha256`; `names` (file names seen for the key when read, at most 20); `installName` and `loads` (without system and Swift libraries; capped); `strings` (printable runs: `https://` URLs, strings holding one of the file's names, and strings with a version number, each capped). Build paths carry people's names, so a home path in a load path is cut to its last part, and a string with a home path or email address is dropped.
- Not Mach-O or unreadable load commands: `sha256`, `names`, `unread`; not read again.
- The file is never kept or run. Its strings go only to the store in the **Backend**, never to a log, error or report.

#### Settings bundles pass

`settingsBundles`, store `settings-bundles.jsonl`: the setting names (`features`) of each distinct **Settings Bundle**. Nothing shows them at present. A name can hold a path, email, link or `@handle`, so whatever shows them must leave those out first.

- **Which builds**: only those with a tweak library (an SDK can ship a tweak-like bundle). `settingsBundlesOf(facts, ignoredLibraries)` gives the bundles that count, and whatever shows Features must ask it with `config.ignoredLibraries`.
- **Which bundles**: those with a `Root.plist` or English `.strings` file in `tweakFiles` (`en.lproj`, else `Base.lproj`).
- **Key**: `crc32:size` of `Root.plist`, else of each English `.strings` file in path order, comma-joined.
- **Reading**: at most 16 `.strings` files and the `Root.plist` (1 MiB each). Child panes (`PSLinkCell`, `PSChildPaneSpecifier`) are followed breadth first, at most 3 deep and 20 in all. A `Root.plist` that is no plist, or a file whose size or CRC32 changed, fails the key.
- **Names**: with a `Root.plist`, item labels translated through the English strings (no group titles); without one, the English values that look like labels (short, no end punctuation, placeholders or links, not common interface words). One line each, at most 80 characters, no blanks, bare keys or repeats, at most 300.

#### Extension types

`extensionTypes`, store `extension-types.json`: what each app extension is.

- **Key** `<real bundle ID>/<extension folder name without .appex>`, verified builds only.
- **Read**: the extension's `Info.plist` (`PlugIns/`, else `Extensions/`) from the newest build with the key, at most 1 MiB.
- **Record**: `extensionPoint` (`NSExtension.NSExtensionPointIdentifier` or `EXAppExtensionAttributes.EXExtensionPointIdentifier`, else `null`) and `label` (from `extension-points.js`). An unknown identifier is `Other` and is printed once, or as `(not shown)` if not shaped like one, because run logs are public.

#### App icons pass

`appIcons`, store `app-icons.json` and folder `app-icons/`: one icon per bundle ID and **Fingerprint**, so each tweak gets its own and the same tweak in several **Sources** shares one.

- **Key** `<bundle ID>|<Fingerprint key>` (real ID; `ignoredLibraries` left out, so changing them re-reads). Only a bundle ID of letters, digits, `.`, `_`, `-`, at most 155 and not starting with a symbol.
- **Build**: the key's newest verified build whose record has `iconFiles`.
- **Picture**: the largest PNG in the app folder that `iconFiles` names (with `@2x`, `@3x`, `~iphone`, never `~ipad`), at most 4 MB, converted by `cgbi.js` to a standard PNG; if that fails the next largest, at most 3. None (e.g. only in `Assets.car`): `file: null`, no error.
- Read again when the newest build's `iconFiles` differ; a re-read finding nothing keeps the stored picture.
- **Record** `{ file, url, iconFiles, tint }`. **File name** `<crc32>-<size>.png` from the file list; keys with the same picture share it; a download not matching fails the key.
- **Tint**: from the stored PNG, the average of the most common strong colour, else of all opaque pixels, darkened to 3:1 contrast with white; `null` when unreadable or fully transparent.
- **Clean-up** on write: records whose key has no `|` are dropped, and so are files no record names.
- A build writes `site/app-icons/` afresh with only the icons an app uses.

### Budget and politeness

- `ipaReads.maxPerRun` 1,000 on Actions, none for the seed. The full first read runs locally, never on Actions.
- Concurrency per host: 6 for `github.com`, 2 otherwise, `ipaReads.delayMs` apart. Limits are per computer.
- A generic User-Agent (`ipa-sources-bot`) with nothing personal.
- Feeds and IPAs share one polite fetcher with these rules and *Failure handling*'s host rows. Feed requests share their own set per run: HTTPS only, never a login, each redirect hop by its host's rules; a 403, 429 or 503 pauses the host and asks again; other errors fail the feed without retry. Limits: 40 MB, 5 redirects, one at a time, give up after about 5 minutes (backoff at most 2), and a host given up on is skipped for the run's other feeds. A private feed appears in logs and errors only by its slug.
- An **Entry** whose IPA is not read yet is published **unverified**.
- Passes have their own budgets and the same rules.

### Failure handling (local seed run and Actions alike)

| Situation | Behaviour |
|---|---|
| Every host failing (no internet) | Retry every 60 s for up to 15 min, then stop cleanly, saying to run the same command to resume. |
| One host returns 429/403/503 | Back off **that host only**: `Retry-After`, else 1, 2, 4… minutes up to 30. Still blocked after about 60 min: skip it for the run and report. A rate limit never marks a host unreachable. |
| One host gives no answer while the internet works (another host answered in the last 5 minutes, or a `HEAD` to `aggregateURL` gets any answer) | After `hostBackoff.unreachableAfterTries` (3) spaced tries, skip it; its files get no record. A host **that never answered in this run** is marked unreachable in `hosts.json` and skipped for `hostBackoff.recheckAfterDays` (7). One that did answer is skipped for this run only, nothing written, listed under *Hosts skipped this run*. The first answer clears it. `--recheck-hosts` forgets the saved state. |
| One file broken (404, not a zip, no Info.plist) | `failed` with reason and try count; retry after 1, then 2 days; after `ipaReads.maxTries` (3) `unreadable`, rechecked every `ipaReads.recheckAfterDays` (7) days forever. The **Entry** stays unverified and is reported. |
| An upgrade fails | A failure never replaces existing facts: the old `ok` record stays, no try count, the next `seed` retries. A read that no longer gets the old record's bundle ID counts as failed. |
| Ctrl+C or sleep | First: finish in-flight reads, save, exit. Second: exit at once. |
| No known **Entry** points to a record any more | Kept with `missingSince` (removed if it returns); after `ipaReads.pruneAfterDays` (30) moved to the facts archive. Known means listed or in the **Entry** archive, excluded origins aside, `unreadable` included. Only the daily build marks and archives, after the sanity check (never `seed`). |
| An archived record's IPA is known again | `build` and `seed` move it back before choosing what to read. |
| Crash mid-write | The store is appended one line per result; an unparseable last line is ignored. At the end of a run (and in `seed:upload`) it is compacted: latest record per URL, sorted by URL. |

Re-running resumes: `ok` URLs and not-yet-due `unreadable` ones are skipped; `seed` also re-reads `ok` records below the current **Facts version**. Order: never tried, due retries, upgrades (`seed` only), due rechecks. A progress line shows done, total, failed, paused hosts, time left, the pass and the part.

### Local seed run

- `npm run seed`: *Collect* (no previous-count comparison), then inspect every IPA of those **Entries** and of the archive-only ones (no excluded origin; it does not write to the **Entry** archive), including `ok` records below the current **Facts version**, then every pass, all unlimited. Archived facts records are moved back instead of read. An old record stays in use until replaced. It writes under `.cache/_state/`, and `.cache/seed-report.md` at the end of every run (counts, per-host and per-pass totals, failures with reasons).
- **Which Backend.** `BACKEND_REPO` (`owner/name`) from the environment, which wins, or a gitignored `.env`. Missing or malformed stops before any git call without repeating the value. The name is never written into config, a log or a report, and is removed from git's error messages. The remote is `https://github.com/<BACKEND_REPO>.git` with the user's git login.
- The commands keep a clone in `.cache/backend` and move state by the state-file list (*Code and tests*): facts store, archive, **Entry** archive and pass stores both ways, `bridges.json` only down; `hosts.json`, avatars and `variants.json` neither.
- **`BACKEND_DIR`** (optional, environment or `.env`, relative to the repository folder): the user's own clone, used instead, for logins that need SSH. Checked before any network call: a git clone whose every `origin` URL (push too) is that GitHub repository (no SSH host aliases); its `origin` is never rewritten. Nothing of the user's is discarded: stop on uncommitted changes (tracked files or state files) or commits on no `origin` branch. A finished command leaves only what was committed and pushed; a killed one leaves files and the next stops. Commits use the repository folder's git identity, passed by environment; no git config is written. Messages name neither repository nor folder.
- Merging facts records: `ok` wins, then higher **Facts version**, newer read or attempt; for the same read the **Backend**'s is kept with the build's `missingSince`. A seed never prunes.
- `npm run seed:download` merges the **Backend** into `.cache/_state`, pushes nothing.
- `seed` does that merge at the start of every run, so known IPAs are not re-read and a seed continues on another computer. If the **Backend** is unreachable it says so and continues locally. `--no-download` skips it and needs no `BACKEND_REPO`; for a clean re-read delete `.cache/_state/ipa-facts/` too.
- **Split seed**: `seed --part i/n` (2 to 16 computers, `i` from 1), checked before any network or git call.
  - Part = first 32 bits of the SHA-1 of the **Facts key** (or pass key) modulo `n`, plus 1, so parts never overlap, cover everything and ignore fastsign tokens. All computers must run the same code.
  - Only the part's IPAs and pass keys are read; archived records are all moved back (no request). Pass keys come from every IPA the computer holds, so it learns other parts' keys only after they upload: run `seed` + `seed:upload` on each, then both again.
  - What one network cannot reach stays unread until a seed without `--part`.
  - The report and progress line cover only the part. A split seed may record a key from an older build than a whole one would.
- `npm run seed:upload`: pull, merge the local facts store, archives and pass stores into the **Backend** and push (*State folder sync*). Uploads may happen in any order or at once. It refuses, pushing nothing: a local store still in the old single file, or empty; IPAs never attempted (only the part's with `--part`; `--force` overrides; failures awaiting retry don't block); a **Backend** without `variants.json` (not filled yet, or the wrong repository).
- No seed command writes this repository or `publish`.

## App Store lookup

The daily build (not `seed`) asks Apple's public lookup API about the real bundle IDs in the facts ([ADR-0006](adr/0006-app-store-lookup.md)), never a **Variant ID** or JSON ID. A **Source File** uses only the genre and screenshots. IDs not made of letters, digits, `.`, `_`, `-` (at most 255) are not asked.

- **Due**: IDs without a record; records older than `appStore.recheckAfterDays` (30), oldest first, at most a thirtieth of all records per run (at least `appStore.minRechecksPerRun`, 200).
- **Requests**: `https://itunes.apple.com/lookup`, up to `appStore.idsPerRequest` (100; Apple fails at 200) IDs. A found app is asked by `id=` in its storefront; others by `bundleId=`, case-insensitively, in `us`, then `cn`, `jp`, `kr`.
- **Politeness**: one at a time, `appStore.delayMs` (3.5 s) apart; a failure (no answer, non-2xx, over 20 MB, bad JSON, no `results`) is retried once after `appStore.retryAfterSeconds`; then the records stay due. After a second 403, 429 or 503 nothing more is asked. A lookup never fails the run.
- **Records** (`app-store.jsonl`, sorted by ID): found: `{ key, status: "ok", checkedAt, firstFoundAt, storefront }` plus type- and length-checked fields of the answer (see `app-store.js`); no longer returned: the same with `missingSince` until it returns; never found: `{ key, status: "missing", checkedAt }`, only after all four storefronts answered.

## Variants

### App

Within one **Source**, **Entries** sharing a bundle ID form an **App**: the real ID from Info.plist when known, else the JSON's `bundleIdentifier`.

### Fingerprint

Within an **App**, **Entries** with the same **Fingerprint** are one **Variant**. It is:

- the set of injected library names, normalized: basename, lowercase, without `.dylib`, digits and punctuation (`NXTikTok-1.0.dylib` → `nxtiktok`), leaving out `ignoredLibraries` (generic sideload helpers)
- whether the IPA has any extensions (yes or no)

So a "No Plugins" build is its own **Variant**; builds of one tweak for older iOS are versions of the same **Variant** (Stores pick by `minOSVersion`); a tweak that adds or renames a library becomes a new one, deliberately, since a wrong merge could "update" someone to another tweak. New library names are listed in the report.

**Unverified Entries** are grouped by exact name within the **App**, with provisional (unpinned) IDs, and join their **Fingerprint**'s **Variant** once read.

`variant-overrides.json` (a list, maintainer only; missing means none) merges or splits **Variants**; `source` may be a **Developer Source**. A `variantOverrides` key left in `sources.json` stops the build.

- `{ "source": "<slug>", "bundleID": "<real ID>", "merge": ["<Fingerprint>", "<Fingerprint>"] }`: one **Variant**, taking the first's ID
- `{ "source": "<slug>", "split": ["<download URL>", …], "as": "<label>" }`: their own **Variant**

A **Fingerprint** is written as the sorted library names joined by `+` (or `none`), then `|ext` or `|noext`, e.g. `ytabconfig+ytkace|ext`. The report shows it for new **Variants**.

### Variant ID

- **Real-ID keeper**: one **Variant** per **App** keeps the real bundle ID (AltStore rejects an IPA whose ID differs): the one with the most **Entries** when the **App** first has a verified **Variant**, **pinned forever**. An **App** with one **Variant** always uses the real ID.
- Every other gets `<real ID>.<tweak>[-<maker>]`:
  - `<tweak>` from the newest **Entry**'s name when first seen, without words repeating the bundle ID and without repeats; when nothing is left, from the **Fingerprint**: library names, or `no-extensions` / `unmodified`
  - `<maker>` only when a `makers` name appears in the library names or **Entry** name; never guessed or repeated
- Normalization: (1) NFKD, strip accents; (2) lowercase; (3) remove version-like tokens (`1.2.2`, `v9.51.1`, `b24`, `beta 24`, `build 10`); (4) other than `a–z`/`0–9` becomes `-`, collapse and trim; (5) suffix at most 40 characters; (6) empty → `variant`; (7) a clash within the **App** → `-2`, `-3`…
- **Pinned**: `variants.json` maps (Source slug, real bundle ID, **Fingerprint**) to the **Variant ID**, records the real-ID keeper and each **Variant**'s current download URLs. A vanished **Variant** stays, so its ID is never reused. An ID is computed once, then looked up. If **Fingerprint** rules change, a new group inherits the ID of the now-absent **Variant** holding most of its **Entries**.
- **Provisional IDs**: before any build of an **App** is verified, its largest name group borrows the real ID; others get one computed from their name. Neither is stored.

### Versions inside a Variant

Newest first by `versionDate`; ties keep the *What is published* order. Of repeated `version`+`buildVersion` only the first is kept.

## Source File format

`sources/<slug>.json`, pretty-printed, in the **Aggregate Repo**'s hybrid AltStore + ESign shape.

Top level:

- `name`; `identifier`: `<identifierPrefix>.<slug>` (unique per file: Feather and BariStore merge repeats)
- `subtitle`: the kind of **Source**, e.g. "Telegram channel"
- `description`, built: "Apps from <name>, <kind>: <n> apps, builds checked from their IPAs and unchecked ones marked. Updated daily by <host of baseURL> from Alan’s Gigantic Repo and feeds." `<kind>`: "a Telegram channel", "a repository", "a website", "a developer’s own releases" or "mixed Sources"
- `tintColor`: from the published PNG icon or tile; absent for a JPEG, an unreadable PNG, or a `sources.json` `iconURL`
- `sourceURL`: `<baseURL>/sources/<slug>.json`
- `iconURL`: `sources.json`'s, else the published icon
- `website` if known; `META: { repoName, repoIcon }`; `news: []`
- `apps`: one per **Variant**, newest first

Each app:

- `name`: the newest **Entry**'s, unchanged except: clashes within a file get the first differing fact appended ("(No Plugins)", a library, the maker), and labels "(TrollStore)" (the **Source**'s text says TrollStore or jailbreak only) and "(iPad)" / "(Apple TV)" (no iPhone)
- `bundleIdentifier`, `bundleID`: the **Variant ID**
- `iconURL`, `icon`: the newest **Entry**'s http(s) icon; only without one, the stored icon of the newest verified build (`<baseURL>/app-icons/…`). A **Source**'s own icon is never replaced.
- `developerName`, `subtitle`: the newest **Entry**'s
- `category`: one of AltStore's eight lowercase values (`developer`, `entertainment`, `games`, `lifestyle`, `photo-video`, `social`, `utilities`, `other`) or absent, never free-form. The first that gives one (genre table in `category.js`):
  1. the genre in `iTunesMetadata.plist` of the **Variant**'s newest build that has one
  2. the same **App**'s across all **Sources** (verified only): a plist genre, else the *App Store lookup* primary genre
  3. the newest **Entry**'s `category`, lowercased, if one of the eight or an alias; any other non-empty value is `other`

  A genre maps by number, else by English name; an unknown number is `other`, 7001–7019 are `games`, an unknown name without number is none.
- `tintColor`: always six hex digits, no `#`: the newest **Entry**'s unless missing, unusable or `000000` (three digits widened; eight left out, as Stores disagree on their order); else the stored icon's tint; else `000000`
- `screenshots`, `screenshotURLs`: the newest **Entry**'s in one shape ([store-compatibility.md](store-compatibility.md)), else the App Store record's (at most 10, iPhone only, verified builds only):
  - `screenshots` is `{ iphone, ipad }`; an item is a URL or `{ imageURL, width, height }` with whole sizes 1–32767
  - an iPad screenshot without a size is left out (AltStore and SideStore reject the source)
  - `screenshotURLs` lists the iPhone URLs (the **Entry**'s own list when it has no iPhone `screenshots`); non-http(s) items and empty fields are dropped
- `localizedDescription`: the newest version's **Facts Summary**, then the newest **Entry**'s cleaned description
- `versions[]`, newest first:
  - `version`, `buildVersion` from Info.plist when known (AltStore checks them against the app), else the JSON; `buildVersion` only when known
  - `date`: `YYYY-MM-DD` or whole-second UTC (`2026-12-21T10:20:30Z`), never fractional
  - `downloadURL`; `size` (real `Content-Length` when known); `minOSVersion` (Info.plist when known)
  - `localizedDescription`: that build's **Facts Summary** and cleaned description
- legacy top-level fields from the newest version: `version`, `versionDate`, `versionDescription`, `downloadURL`, `size`, `minOSVersion`, `fullDate`, `type`

### Validation (one bad app must not break a whole Source File)

AltStore, SideStore and Feather reject the whole source for one invalid app, so every app is checked:

- non-empty strings `name`, `bundleIdentifier`, `developerName`, `localizedDescription`
- a valid `iconURL` (an app without an **Entry** icon is published once its icon is read)
- at least one version, each with a string `version`, a `date` as `YYYY-MM-DD` or `YYYY-MM-DDTHH:MM:SS` with `Z` or `±HH:MM`, a valid `downloadURL`, an integer `size`
- `minOSVersion` a string; `tintColor` six hex digits; `screenshotURLs` URLs; `screenshots` `{ iphone, ipad }` with a size on every iPad one; `category` one of the eight; no `marketplaceID`
- the file's own `description` and `tintColor` are checked too; a failure there stops the build

Safe repairs come first (percent-encode URLs, numeric versions to strings, drop fractional seconds, widen tints, rewrite screenshots). An app still failing is left out and reported.

### Facts Summary

At the top of each description: warnings, facts, footer.

```
⚠ Source says: TrollStore/Jailbreak only
⚠ Listed under a changed bundle ID, so each different build of this app is listed and updated separately. AltStore can't install it. In SideStore turn off Settings → Advanced → User Customizations → Bundle Identifier Check.
• Tweaks: YTLite 5.2, YouPiP
• Bundle ID: com.google.ios.youtube
• iOS 15.0 or later · iPhone, iPad · uses 7 App IDs
✔ Verified from the IPA · ipa-sources.aadityajain.dev
──────────
<the Source's original description>
```

**Warnings**, only when they apply, in this order:

- `⚠ Not yet verified; details below are the Source's` (unverified), or `⚠ Could not be verified (<reason>; rechecked weekly); details below are the Source's` (`unreadable`)
- `⚠ Unchecked: Info.plist is packed with LZMA, which is not read here; details marked "Source says" are not from the IPA`
- `⚠ Damaged zip: <what is wrong>. It may not install.`
- `⚠ Source says: TrollStore/Jailbreak only`
- `⚠ Not made for iPhone`
- the changed bundle ID note, on every derived **Variant ID** (provisional too), never on the real-ID keeper

**Facts:**

- `• Tweaks:` the main tweaks, with versions where known; `none (unmodified app)` when there are no libraries
- `• Bundle ID:` the IPA's own (also on derived **Variants**); omitted when Info.plist was not read; control characters become spaces
- iOS line: minimum iOS, devices and, with extensions, `uses N App IDs` (app plus one per extension), leaving out the unknown (`• Uses N App IDs` with nothing else). Without Info.plist the minimum iOS is the JSON's, marked `(Source says)`.
- An unverified or unreadable build has only the iOS line, from the JSON.

**Tweak names** use the tweak files store only for version 2 facts, as far as read; else every injected library by name, no version.

- A **helper** (loaded by another tweak, not by `main.loads`; compared by file name) is left out, unless it is loaded only by an ignored library, the main program was not read, or everything would be left out. There is no maker-patch rule.
- A **version** is a 2 to 4 number version written right after the library's own name (`YTLite 5.2`, `v5.2`, `-5.2`, `(5.2)`, `version 5.2`); none when two differ, for the app's own version, or for a name under 3 characters or already ending in a version.

**Collected but not shown**: Settings Bundle feature names, extension types and whether a **Tweak File** changed between builds; the data stays for other uses such as the website.

**Footer**: `✔ Verified from the IPA · <host of baseURL>`, or `✔ Partly verified from the IPA (file list only) · <host of baseURL>` without Info.plist; none when unverified. No load path or tweak string other than a version number is ever shown (they can name people). Size is not listed; Stores show it.

## Outputs on the `publish` branch

```
site/index.html            the index page
site/styles.css, app.js, logic.js, favicon.svg
site/index.json            run summary + one record per Source
site/sources/<slug>.json   one Source File per Source
site/icons/<slug>.png|jpg  one icon per Source
site/app-icons/<crc32>-<size>.png  stand-in app icons (absent when none)
wrangler.jsonc             the Worker config, copied from deploy/
```

- Only `site/` is served. A build writes `sources/`, `icons/` and `app-icons/` afresh. Leftovers from older layouts (`_state/`, root `index.html`, `index.json`, `sources/`) are removed; the sanity check reads an old root `index.json` if `site/index.json` is missing.
- `index.json`: `generatedAt`, the **Aggregate Repo**'s **Entry** count, and per **Source** (in *Sources* order): `slug`, `name`, `kind`, `url`, `apps` (**Variants**), `entries`, `unverified`, `trust`, `trustReason` (or `null`), `cautionReason` (kept for older readers), `icon` (path relative to the site root, or `null`), `lastRead` (newest last good read, `YYYY-MM-DD`, among the inputs listing any of its **Entries**: a feed from `upstreams.json`, a 304 included; the **Aggregate Repo** only for **Entries** its last good read listed; else `null`).
- `index.html` (code in `src/page/`) is static with every row in the HTML: a filterable, sortable table of **Sources** with definitions, **Trust Levels** and their reasons, "Not updated since <date>" after 14 days, **Unclassified** always last, and ticked URLs as a one-per-line list for BariStore's bulk import. It makes no request to another site (CSP `default-src 'none'` plus `'self'`, nothing inline) and escapes every third-party string.
- **Run report** (step summary and artifact): what was skipped, failed, changed or unknown, by input, host, pass and **Source**, and the **Shared Bundle IDs**. It names feeds by slug only, removes addresses from errors, and changes no published file. It warns when never-tried IPAs exceed 3% of all URLs (a host changing its URLs shows there first).

## Store compatibility notes (for index.html and README)

- **Feather, Ksign, BariStore**: every **Variant** shows and installs. Feather and BariStore track updates per **Variant**.
- **SideStore**: derived **Variant IDs** install only with *Settings → Advanced → User Customizations → Bundle Identifier Check* off.
- **AltStore**: only the real-ID **Variant** installs; there is no setting to skip the check.
- **Variant IDs** never change once published. A **Source**'s URL changes only if `baseURL` does (every user must re-add). `identifierPrefix` stays `io.github.aadityajain-dev.ipa-sources` for good.

## The state, in the Backend

The **Backend** is a private repository, state folder at the root of `main` ([ADR-0005](adr/0005-private-state-public-code.md)). Its `owner/name` is the secret `BACKEND_REPO`, never written into code, config or docs. It holds exactly the files of the state-file list (*Code and tests*). Two formats not given elsewhere:

- `bridges.json`: slug → private feed URL, edited by hand (the build does not read it yet)
- `upstreams.json`: per input (`aggregate`, `feed:<slug>`) `{ "lastGoodRead", "count", "http": { "etag"?, "lastModified"? }, "identifier"? }`, sorted; only the daily build reads and writes it

Nothing from it goes into a public output: summaries and artifacts keep counts, URLs and names, never state records.

## State folder sync

`backend.js` keeps a state folder that is a git clone in step with its remote; credentials come from the caller. Apart from hand edits of `bridges.json`, only the workflow (`state-push`) and the seed commands write the **Backend**.

- **Pull** clones or fetches and makes the state files the remote's, leaving other untracked files. A failed clone into an empty folder is removed. A `BACKEND_DIR` clone is never cloned and nothing of the user's is discarded.
- **Push** commits only state-file paths, and only on change; never `bridges.json`; of a retired file only its removal.
- If the remote moved or a push fails, refetch, rebuild the commit and retry, up to 3 times, then fail loudly. A file one writer changed keeps that change (removals too); a file both changed is merged by its rule.
- **A pin is never changed under a writer**: if merging `variants.json` would change a **Variant ID** or real-ID choice this writer holds (or give two new **Variants** one ID), nothing is pushed and the run stops before publishing.
- Git calls time out after 30 s (5 minutes for seed commands). Tokens and `user:pass@` are masked, and state contents are never logged.

## Workflow (`.github/workflows/publish.yml`)

- `schedule` daily 03:00 UTC and `workflow_dispatch`; `contents: write`; a `concurrency` group.
- Secrets `BACKEND_REPO` and `BACKEND_TOKEN` (fine-grained, that repository only, *Contents: Read and write*). Fork pull requests never get them.
- Steps: (1) stop if either secret is empty (an empty repository would check out this one); (2) check out `main`, Node from `.nvmrc`, `npm ci`, `npm run test:all`; (3) check out `publish` into a work folder (orphan if new); (4) check out the **Backend** into `./backend`, after the tests so the token is not on disk during them (failure: `BACKEND_TOKEN missing or expired`); (5) `build --state backend`; (6) upload `repo.json` and the report as 14-day artifacts, nothing from `backend/`; (7) `state-push --state backend`; (8) only if that succeeded, commit and push `publish` if changed.
- **The Backend is pushed first**, or a run could publish **Variant IDs** the registry never saved. If only the `publish` push fails, the next run publishes with the saved IDs.
- Cloudflare serves the site as a static-assets Worker `ipa-sources`: Workers Builds deploys every push to `publish` (production branch `publish`, no preview builds, no build command, `npx wrangler deploy`). Every build copies `deploy/wrangler.jsonc` to the root of `publish`; its `name` must match the Worker's. Domain `ipa-sources.aadityajain.dev`. Free-plan limits: 20,000 files, 25 MiB each.

## Workflow (`.github/workflows/test.yml`)

- `pull_request` to `main`, forks included. Never `pull_request_target`.
- `contents: read`, no secrets, `persist-credentials: false`.
- `npm ci`, `npm run test:all`, then `source:check -- --changed` against the base `feeds.json`, report in the step summary. No feed URL or slug goes into a shell command.

## Workflow (`.github/workflows/token-monitor.yml`)

Watches the `<token>` in fastsign's `/d/<token>/` links. Separate from `publish.yml`; never touches `publish`.

- Hourly at minute 17 and `workflow_dispatch` (cron can be late, so intervals are approximate); `contents: write`; its own `concurrency` group; no `npm ci`, no tests.
- Runs `node src/cli.js token-check --log-dir log` on the orphan `token-log` branch (created by the first run, deployed by nothing), committing only on change.
- `token-check` streams the Aggregate Repo to the first token link (at most 64 KB). On a change it makes one `Range: bytes=0-0` `GET` under the previous token and appends a line to `token-log.jsonl`:

  ```
  { seenAt, token, previousToken, previousSeenAt, intervalMinutes, oldToken: { status, honouredRange } | null }
  ```

  The first entry's last four are `null`; `status` is `null` when the request failed. The job fails only when the current token cannot be read.

## Commands

`node src/cli.js <command>` (also `npm run build`, `seed`, `seed:upload`, `seed:download`):

- `build`: `--out <dir>` (default `publish`), `--state <dir>` (default `<out>/_state`; if elsewhere nothing is written under `<out>/_state`), `--budget <n>`, `--aggregate <file>`, `--save-aggregate <file>`, `--report <file>`, `--recheck-hosts`. It exits 1 before fetching when the state folder has no `variants.json` but `<out>/site/index.json` exists (it would pick published **Variant IDs** again).
- `seed`: `--state <dir>` (default `.cache/_state`), `--aggregate <file>`, `--recheck-hosts`, `--no-download`, `--part <i/n>`
- `seed-upload`: `--force`, `--part <i/n>`; `seed-download`: no options (see *Local seed run*)
- `state-push`: `--state <dir>` (required), `--message <text>`; exit 1 if it cannot push
- `token-check`: `--log-dir <dir>` (required)
- `npm run source:check`, `npm run icons:check`: see above

## Config (`config.json` on `main`)

`BACKEND_REPO` (secret) and `BACKEND_DIR` (per computer) are kept out, in the environment or `.env`.

- `aggregateURL`, `baseURL`, `identifierPrefix`, `minEntryRatio`, `stripDescriptionPatterns`
- `ipaReads`: `maxPerRun`, `concurrency` (per host plus `default`), `delayMs`, `timeoutMs`, `userAgent`, `maxTries` (3), `recheckAfterDays` (7), `pruneAfterDays` (30)
- `appStore`: `delayMs`, `retryAfterSeconds`, `idsPerRequest`, `recheckAfterDays`, `minRechecksPerRun`
- `hostBackoff`: `maxWaitMinutes`, `giveUpAfterMinutes`, `unreachableAfterTries`, `recheckAfterDays`
- `offline`: `retryEverySeconds`, `giveUpAfterMinutes`
- `excludedOrigins`, `ignoredLibraries`, `makers`
- `passes`: `<name>: { "maxPerRun": n }` (whole number ≥ 0). Defaults: `tweakFiles` 300, `settingsBundles` 300, `extensionTypes` 500, `appIcons` 200

## Code and tests

- Node ≥ 22, ES modules. The pipeline uses built-ins only; the index page adds the dev dependencies `tailwindcss`, `@tailwindcss/cli`, `lucide-static`. Modules in `src/` are testable without the network (fetch is injected; git tests use local bare repositories).
- **Entry archive**: `entry-archive/`, one JSON line per **Facts key** in 16 files named like the facts store's: `{ key, entry, firstSeen, lastSeen, from, sourceSlug? }`, with the raw **Entry** and its newest real URL; `from` lists the inputs that listed it on `lastSeen` with positions. An **Entry** without a download URL is not kept. Appends are immediate; a bad last line is ignored; nothing is removed. Merging two copies: per key the newer `lastSeen` wins with its `entry` and `from`; same day, `from` is the union and the second copy's `entry` wins; `firstSeen` is the earlier; `sourceSlug` is the earlier line's (same day: the first copy's, else the second's).
- **The state-file list** (`STATE_FILES` in `state-files.js`) names every state file, its merge rule and whether the seed moves it. Add new stores there.

  | Path | Merge rule | Seed commands |
  |---|---|---|
  | `ipa-facts/` | `facts`: per file, by record | download and upload |
  | `ipa-facts.jsonl` | `retired`: its removal is committed after migration; if another writer changed it, it stays and is reported | neither |
  | `ipa-facts-archive/` | `facts` | download and upload |
  | `variants.json` | `registry`: union by key; the remote's pin wins | neither |
  | `entry-archive/` | `entries`, per file: as above, the pushing writer's `entry` winning a same-day tie, `sourceSlug` the earlier or the remote's (in a seed merge the **Backend**'s `entry` wins) | download and upload |
  | `hosts.json` | `ours` | neither |
  | `avatars/` | `ours`, per file | neither |
  | `bridges.json` | `theirs`: never committed by a push | download only |
  | `upstreams.json` | `upstreams`: per input the newer `lastGoodRead`; same day ours | neither |
  | a pass's store | `newer`: union by key; `ok` beats failure, else newer `checkedAt` | download and upload |
  | `app-store.jsonl` | `newer` (`ok` beats `missing`) | download and upload |
  | a pass's folder | `follows`: the file whose index record `newer` keeps | download and upload |

- **Fast and slow tests.** `test/*.test.js` are fast (`npm test`); `test/slow/` creates git repositories or runs whole builds (`npm run test:slow`); `npm run test:all` runs both, as both workflows do, and nothing is published if it fails. Fixtures are small and hand-made, hostile inputs included.

## Comments

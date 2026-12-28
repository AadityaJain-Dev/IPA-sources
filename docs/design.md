# Source splitter: one Source File per Source, published daily

Agreed in a design session on 2026-12-21/22 and built on 2026-12-22. This is the design record: keep it in step with the code when behaviour changes. Vocabulary: [GLOSSARY.md](../GLOSSARY.md). Why the big decisions went the way they did: [docs/adr/](adr/). Facts behind them: [docs/aggregate-repo.md](aggregate-repo.md) and [docs/store-compatibility.md](store-compatibility.md).

## Goal

Split the **Aggregate Repo** (`https://fastsign.dev/repo.json`, Alan's Gigantic Repo) into one **Source File** per **Source**. Each **Store** then shows the real **Source** name, and a person can add only the **Sources** they trust. Each build also gets verified facts from its IPA, so its description becomes useful.

It must work in every common **Store**: AltStore, SideStore, Feather, Ksign, BariStore, FlareStore, and stay harmless for ESign/Scarlet-style readers.

## Non-goals (decided)

- **Entries** come only from the **Aggregate Repo** and AltStore-format feeds (decided 2026-12-27, [ADR-0004](adr/0004-read-only-json.md)). This repository never hosts an IPA, scrapes a website, reads GitHub releases or runs a Telegram client. Feeds are not read yet.
- No filtering by age, by iOS version (no floor and no ceiling) or by device. Everything is kept.
- No per-device **Source Files** for now: rejected, see [closed](../.scratch/closed.md).
- No BariStore-only output. What our **Source Files** cannot fix in BariStore is fixed in BariStore itself (decided 2026-12-28): the maintainer files the issue there, and an agent makes the change in the maintainer's fork.
- No minified output. JSON is pretty-printed with a 2-space indent: about 6% more after gzip, not noticeable.
- No `appPermissions` in **Source Files** (decided 2026-12-27). Without entitlements, AltStore's undeclared-permissions alert stays anyway. Reading them needs the whole compressed main program, which was judged not worth downloading. An empty usage description would make AltStore and SideStore reject the whole **Source File**. The IPA's permission keys are still collected as internal data for the website. See [closed](../.scratch/closed.md) and [store-compatibility.md](store-compatibility.md).

## Pipeline (one run)

1. **Collect** (`src/collect.js`). Each **Collector** gives one result per input it reads; their **Entries** are merged into one list, the **Aggregate Repo**'s first and then each feed's in slug order, each in its own order. There are two kinds: the **Aggregate Repo**'s, which runs first, and the **Feed Collector**, one per public feed in `feeds.json`, in slug order; `build` and `seed` run both. With no feeds only the first runs. The **Aggregate Repo** **Collector** downloads the file (or reads `--aggregate`); keep the raw file only as a workflow artifact (14 days), never in git.

   **Merge**: two **Entries** that two inputs list with one **Facts key** are one, never compared by raw URL. A feed's copy wins over the **Aggregate Repo**'s, and between two feeds the slug that sorts first. The URL kept is the **Aggregate Repo**'s where it lists the file: URLs with one **Facts key** differ only in a fastsign token, and its own is the newest. One input's own **Entries** are never merged, so without feeds the merge changes nothing.

   **Sanity check per input**: a feed is failed for the run when its **Collector** throws, returns an error or no list, or gives fewer than `minEntryRatio` of its `count` in `upstreams.json`. A failed feed never stops the run: its **Entries** are not refreshed, so they stay published from the **Entry** archive, where they keep it in their `from`, and its record stays as it was. Its **Source** keeps the name and website published before. An answer of `notModified` (HTTP 304) is a good read that keeps the previous `count`. Only the **Aggregate Repo**'s failure stops publishing.

   **Contract**: `collect(ctx)` returns one result per input, `{ input, entries, meta?, notModified?, http?, text? }` or `{ input, error }`. A feed **Collector**'s `id` is its input (`feed:<slug>`), one per feed: `ctx.state` is then that feed's saved `http` (`etag`, `lastModified`), `lastGoodRead` and `identifier`, and a throw fails only that feed. A `200` returns the new `http` (none forgets the old one); `notModified` lists its **Entries** from `ctx.archive` and may leave `http` out.

   **Feed Collector** (`src/feed-collector.js`): one `GET` per feed per run (see *Budget and politeness*), parsed with `parseFeed`. A private feed is not read yet.
   - It sends `If-None-Match` / `If-Modified-Since` from the saved `http`, but only when the **Entry** archive holds lines for the feed, so a `304` always has something to list.
   - A `304` is a good read without a parse. Its **Entries** are the archived lines whose `from` names the feed and that were listed at or after its last good read, in their saved positions. The `identifier` of that read is carried over.
   - Its **Entries** are cleaned with the **Aggregate Repo**'s rules (step 3).
   - It fails for the run, with a line in the run report, when the feed is over 40 MB, is not HTTPS (or has a login in its URL), redirects somewhere that is not followed, answers with an error, does not parse, has no version with an HTTPS `downloadURL`, or repeats the `identifier` of an earlier feed in slug order. An earlier feed that answers `304` or fails today counts with the `identifier` of its last good read.

   The **Aggregate Repo**'s sanity check: stop without publishing if any of these hold:
   - the download fails
   - the JSON is invalid
   - `apps` is missing
   - the **Entry** count is below `minEntryRatio` (0.5) of the previous run's count, taken from the published `index.json`

   Yesterday's published files then stay live. The check is on what `repo.json` itself holds, not on the **Entry** archive, and `index.json`'s **Aggregate Repo** count stays that of `repo.json`.
2. **Keep** every listed **Entry** in the **Entry** archive (`entry-archive/` in the state folder; format under *Code and tests*), as it came (after the merge), with `from`: each input that listed it, with its position there. A line made for the first time also gets `sourceSlug`, the slug of the first feed in slug order that listed it; a line that exists never gets one later. Of two **Entries** with one **Facts key** (a few share a download URL), the first is kept. An **Entry** the **Aggregate Repo** no longer lists therefore stays known (see *What is published* below).
3. **Clean** each **Entry**, today's and the ones only the archive has alike, so a changed rule applies to old lines too:
   - Drop the aggregator's appended promo line (`stripDescriptionPatterns` in `config.json`). Today that is the "Get pinged … discord.gg/mnJjP5qJRC" trailer, on 16,117 of 16,118 **Entries**. Each **Source**'s own text stays.
   - Drop the top-level `news` (a cert-seller ad).
   - Drop **Entries** whose **Download Origin** is in `excludedOrigins` (see *Sources*).
4. **Inspect IPAs** that have no saved facts yet, within this run's budget, then run the **passes** over what they hold (see *IPA inspection*). This covers every **Entry** the build knows: today's, and every archived one not from an excluded origin, `unreadable` ones included.
   Then **look up** the real bundle IDs of those facts in the App Store (see *App Store lookup*).
5. **Classify** each published **Entry** into a **Source**, the first of these that fits (see *Sources*): a `sources.json` rule for its **Download Origin**; a **Developer Source**, for a GitHub release, wherever it was first seen; the feed of its `sourceSlug`; **Unclassified**. A `sourceSlug` that `feeds.json` no longer lists goes to **Unclassified** and is counted in the run report. Apart from `sourceSlug` the classification is not stored, so a new rule can move an archived **Entry** too.
6. **Group** each **Source**'s **Entries** into **Apps** (by real bundle ID), then into **Variants** (by **Fingerprint**), and give each **Variant** its **Variant ID** (see *Variants*).
7. **Build** each **Source File** (see *Source File format*), plus `index.json`, `index.html` and the run report.
8. **Save** the state to the **Backend**, then **publish** to the `publish` branch: commit only if something changed, keeping history.

**What is published**, none of it from an excluded origin:

- every **Entry** `repo.json` lists today, whatever its IPA's state (an `unreadable` one carries a warning, see *Facts Summary*)
- every archived **Entry** that is no longer listed, while its IPA is not `unreadable` in the facts store. A build therefore stays in its **Source File** for as long as its IPA can still be downloaded, even when the **Aggregate Repo** drops it or disappears. A good weekly recheck brings an `unreadable` one back.

The listed **Entries** go to cleaning, classification and grouping first, in `repo.json`'s order, then the archive-only ones in **Facts key** order, so ties between builds resolve as they would without the archive.

## Sources

- Mapping file **`sources.json`** on `main`, maintained by a human. One record per **Source**:
  - `slug`: written once by hand and **never changed**, because it is part of the published URL and `identifier`
  - `name`: the display name shown in **Stores**, for example `@kamohacks`, `AppTesters IPA Repo`, `TubeVault`
  - `kind`: `telegram`, `repository` or `website`
  - `match`: a list of **Download Origin** rules:
    - `{ "telegram": "<handle>" }` matches `fastsign.dev/d/<token>/<handle>/…`
    - `{ "github": "<owner>/<repo>" }` matches `github.com/<owner>/<repo>/…`
    - `{ "host": "<host>" }` matches any other host
  - optional `iconURL`, which replaces the published icon (see *Source icons*)
  - optional `iconFrom`, where the saved icon in `icons/` came from (see *Source icons*)
  - optional `website`; without it, a Telegram **Source** links to `t.me/<handle>` and a GitHub one to its repository
- **Bootstrap**: a one-time script builds a first `sources.json` from today's data and from the **Source** list on the **Aggregate Repo**'s homepage. That is the 14 Telegram handles plus the repository and host origins with ≥3 **Entries**. A human reviews it.
- The Telegram **Sources** depend on fastsign's proxy, so their channels are on the **Wanted List** `wanted/telegram.json` (see *Wanted Lists*).
- **Sources named by feeds**: a `feeds.json` slug that `sources.json` does not have gets a record from the feed's `meta`: `name` (when missing, the name in the previous `index.json`, else the slug), `website` (left out when missing), `kind: "repository"` and `iconFrom: { "catalog": <feed URL> }`, which a private feed never gets. Its **Trust Level** is Standard unless `trust.json` says otherwise. With no **Entries** it gets no **Source File** (one already published is written again) and the run report names it.
- **sourceSlug** is set once, when an **Entry** is first archived, and never changes. An **Entry** first seen through the **Aggregate Repo** has none, so it never moves to a feed's **Source** later.
- **Order**: the named **Sources** (`sources.json`'s and `feeds.json`'s together) by slug, then **Developer Sources** by name, then **Unclassified**.
- **Developer Sources**: an **Entry** that matches no rule but links to an app's own GitHub releases (`github.com/<owner>/<repo>/…`) goes to the **Developer Source** of that GitHub owner. The build makes these; they are not in `sources.json`.
  - one per GitHub owner, compared case-insensitively, whatever the repository
  - `slug`: `github-<owner>`, lowercase, anything not `a–z`/`0–9` turned into `-`. The prefix `github-` is reserved: `sources.json` may not use it.
  - `name`: the most common `developerName` among the owner's **Entries** (a tie goes to the one seen first); without one, the owner. The name follows the data; the slug never changes.
    - When that name doesn't look like the owner (neither holds the first four letters of the other, ignoring case, accents and punctuation), the owner is added in brackets: "osy (utmapp)". Some `developerName` values name the maker of the original app, not whoever publishes the build ("ByteDance" on a TikTok tweak by `raulsaeed`), and the owner shows who really does.
    - When two **Developer Sources** still end up with the same name, the owner is added to each name that doesn't already hold it.
  - `kind`: `developer`; `website` `https://github.com/<owner>`; the icon is a copy of the owner's GitHub avatar (see *Source icons*)
  - a rule in `sources.json` always wins. **Never move published Entries**: **Entries** already in a published **Source** stay there, so a rule is not added to move them into a named **Source**; a better name for an existing **Source** is a display-name change, never a new slug
  - an owner whose repositories appear in the `github` rules of exactly one **Source** goes to that **Source**, not to a **Developer Source** (`quarksources`' PPSSPP joins Quantum Source). An owner shared by two **Sources** (Randomblock1) gets a **Developer Source**.
  - a **Developer Source** listed in the previous `index.json` is written again even when it has no **Entries** left, so a published **Source File** never vanishes
  - On 2026-12-22 this took 239 of 273 unmatched **Entries**, from 190 owners (163 with a single **Entry**). The text of `developerName` was not used as the key, because one owner's **Entries** spell it several ways (LiveContainer: "LiveContainer Team", "LiveContainer", "khanhduytran0"…).
- Hosts that serve one developer's own builds got hand-written `website` **Sources** on 2026-12-22: SideStore Connect, PokeMMO, Hot Tub, Madari Media, Libretro, ScummVM, unc0ver, crystall1ne.dev and MeloNX. AltStore's old file server `f000.backblazeb2.com` joined the AltStore **Source**; the rule covers the whole host, so other files uploaded there would join it too.
- **Entries** that match no rule and are not on GitHub go to the **Unclassified** **Source File** (slug `unclassified`): on 2026-12-22, 18 **Entries** on shared hosts (catbox, Dropbox, SharePoint, archive.org, ipaspot…), where the host can't tell who uploaded a file and `developerName` often names the original author ("Supercell" on hacked Brawl Stars builds). Their **Download Origins** are listed in the report and do **not** fail the run.
- **Excluded origins**: `excludedOrigins` in `config.json` lists **Download Origins** that are not published at all, not even as **Unclassified**, and whose IPAs are not read. Today that is `host:fastsign.dev`, the aggregator's own app. It was published as the `fastsign` **Source** until 2026-12-22 and was removed to keep the aggregator's branding out of the output. This is a deliberate, one-off exception to "a published identity never changes" and to "no filtering": anyone who had added `sources/fastsign.json` stops getting updates.

## Feeds

Contributors add an AltStore-format feed with one line in **`feeds.json`** on `main`, by pull request. The build and the seed read every public feed (see *Pipeline*, *Collect*) and make the **Sources** they name (see *Sources*). Private feeds are not read yet.

```json
{
  "apptesters-ipa-repo": "https://repository.apptesters.org/",
  "some-bridge": "private"
}
```

The feeds listed, all added 2026-12-28: `apptesters-ipa-repo` (AppTesters), `cypwn-ipa-library` (CyPwn), `itorrent-source` (iTorrent, whose builds all land in the `github-xitrix` **Source**) and `neoncat-og-trollstore-ipas` (Neoncat-OG).

- An object of **Source** slug → value, sorted by slug in plain character order (`-` before digits, digits before letters). It starts as `{}`.
- A value is an HTTPS feed URL, or `"private"` when the URL is kept in `bridges.json` in the **Backend**, under the same slug (see *The state, in the Backend*). A private URL never appears in this repository, the report, logs or `index.json`.
- A slug that `sources.json` already has means "this feed is read for that **Source**". A **Source** the **Aggregate Repo** already carries keeps its existing slug.
- A slug is part of a published URL, so it is never renamed once published.

`loadFeeds` (`src/feeds.js`) reads the file and refuses it with a message naming the line and the slug. It refuses:

- broken JSON, or anything but an object
- a slug listed twice (found in the raw text, because `JSON.parse` keeps only one of two equal keys)
- keys out of slug order
- a value that is neither an HTTPS URL nor `"private"`
- a URL with a login in it (`https://user:password@host/`), which cannot be requested
- the same URL twice, or the **Aggregate Repo**'s URL (both compared as parsed URLs without their fragment)
- a slug that breaks a slug rule

**Slug rules** (`checkSlug`), for the ones a file can show:

- lowercase letters, digits and single dashes, 3 to 40 characters
- not only the generic words `repo`, `ipa`, `ipas`, `source`, `store` and `library` (`repo-ipa` is refused, `owo-source` is fine)
- `unclassified` and anything starting with `github-` are reserved, so a feed never takes a slug the build makes

`suggestSlug(name)` makes a slug from a feed's `name`: accents folded, apostrophes dropped, other characters turned into dashes, then cut at a dash to 40 characters ("Blatant's IPA Library" → `blatants-ipa-library`). It gives nothing when no slug passing the rules is left. `duplicateIdentifiers` finds the feeds whose AltStore `identifier` repeats an earlier one in slug order, which the **Feed Collector** uses.

The other rules need the feed itself or the published files, so `source:check` checks them (see *source:check* under *Contributing*).

## Wanted Lists

What has no feed is listed in **`wanted/`** on `main`, so that someone can build a **Bridge** for it in another repository ([ADR-0004](adr/0004-read-only-json.md)). Anyone may add to a list by pull request.

| File | What it lists | One entry |
|---|---|---|
| `wanted/github.json` | GitHub repositories that publish IPAs | `owner/repo` |
| `wanted/telegram.json` | Telegram channels | the channel handle alone (5 to 32 letters, digits or `_`, starting with a letter): no `@`, no link |
| `wanted/websites.json` | websites with IPA downloads | the host, then an optional path, with every `.` written `(dot)`: `www(dot)example(dot)com`. No scheme, so it is never a working link |

- Each file is a JSON array of strings in `Array.prototype.sort()` order (capitals before small letters), without duplicates ignoring case, one entry a line, indented 2 spaces, with a final newline.
- The build never reads them, and nothing here fetches what they name. **Bridges** built elsewhere read them from `main`.
- `test/wanted.test.js` checks only this format, naming the file and the entry at fault. It never checks that a repository, channel or site exists.
- An entry stays after a **Bridge** covers it; the maintainer may remove one that has a feed in `feeds.json`.
- They started from the three Bridge specs in `.scratch/` and from the sources in [other-sources.md](other-sources.md) that none of those specs carried. The website Bridge's out-of-scope sites are not on them.

## Contributing

Anyone may contribute through GitHub issues and pull requests, under the repository's GPL-3.0, with no agreement to sign. A pull request does one of three things:

- **adds a feed**: one line in `feeds.json` (see *Feeds*); nothing else adds a **Source**
- **adds to a Wanted List** (see *Wanted Lists*)
- **changes code**, documentation included

Two guides say how: [CONTRIBUTING.md](../CONTRIBUTING.md) for people and [CONTRIBUTING-AGENTS.md](../CONTRIBUTING-AGENTS.md) for AI agents working for a contributor. They describe only what is built, so a change to what a contributor can do updates them.

The issue forms in `.github/ISSUE_TEMPLATE/` (blank issues are off) are **Add a feed**, **Wanted Source**, **Fix a Source**, **Remove my Source**, **Bug report** and **Feature request**. A private feed's URL goes in none of them: its owner emails it to the maintainer. `.github/pull_request_template.md` is the checklist for a pull request.

### source:check

`npm run source:check -- <feed URL> [--slug <slug>]` (`scripts/check-source.js`, `src/source-check.js`) checks one feed before it is added, and prints a Markdown report to paste into the pull request. Exit code 1 on any failure. A network failure is reported as one, never as a pass.

It reads only public data and writes nothing: the **Aggregate Repo**, the feed, `baseURL`'s `index.json` and every **Source File** it lists, the other public feeds in `feeds.json` (for their `identifier`, which only the feed says) and up to 3 IPAs. It never opens `.cache/`, `_state/`, the **Backend** or a token. Requests go one at a time, `ipaReads.delayMs` apart, with a 15 s timeout (120 s for the **Aggregate Repo**), the bot User-Agent and HTTPS only; a host that answers 403, 429 or 503 is not asked again. The feed is untrusted: its text is escaped and cut to one line in the report.

A line in `feeds.json` with the same slug and URL is the one being added, not a duplicate. Fails:

- the URL is not HTTPS, is the **Aggregate Repo**'s, or is listed under another slug
- the `identifier` is that of another listed public feed (a private one cannot be compared, and one that cannot be read is a warning)
- the host's `robots.txt` disallows the feed; it is a web page (a bot check, login or landing page); it does not parse (`parseFeed`), or has no version with an HTTPS `downloadURL`
- the slug breaks a slug rule (`checkSlug`), or belongs to a private feed
- the slug is in `sources.json`, and no **Entry**'s **Download Origin** matches that **Source**, or more match another one
- more than half of the **Entries** are of another named **Source** (published there, or by its **Download Origin**): that one keeps its slug
- none of the IPAs tried (the first 3 URLs, one `bytes=0-3` request each) starts like a zip

Without `--slug` it suggests one from the feed's `name`, or names the existing slug when most **Entries** are of one **Source**. A slug unlike the name is only a warning. Apps the build's own validation would drop before their IPAs are read are listed as warnings.

The report counts where the **Entries** land, per **Source**: those in a published **Source File** stay there; a new one goes where the **Aggregate Repo**'s copy of it goes, else by **Download Origin**, else to the feed's slug. Every download URL in no published **Source File** (compared by **Facts key**) is unread; over 1,000 means the feed needs a seed.

`--changed <file>` takes `feeds.json` as it was before a change and checks each added or changed public line under its own slug; a `"private"` line is skipped with a note. `test.yml` uses it.

## Trust Levels

- `trust.json` on `main`, maintained by the maintainer: one object keyed by `slug`, for example `{ "ipavault": { "level": "trusted" }, "glesign": { "level": "caution", "reason": "…" } }`.
- `level` is, best first, `verified` (the developer's own host), `trusted` (well regarded), `standard`, `unverified` (little reviewed) or `caution` (known problems). Any level may give a one-line `reason`; `caution` must.
- A **Source** not listed is `standard`, so new **Developer Sources** and **Unclassified** start there. Levels are never computed from data.
- Every **Source** in `sources.json` started as `trusted`. On 2026-12-22 the maintainer regraded them from community listings (FMHY, AltStore's trusted-sources page, awesome-altstore, project sites): `trusted` for first-party developer hosts and clearly recommended catalogs, `standard` for the rest. Reviewed **Sources** are listed explicitly, even at `standard`. Later the same day the maintainer added `verified` and `unverified`, regraded every **Source** again and gave each a reason.
- A missing or unknown level, a `caution` without a reason, or a reason that is not one non-blank line of text stops the build before the site is written. A listed `slug` that matches no **Source** is named in the run report.

## Source icons

Each **Source File** has its own icon, so none borrows the **Aggregate Repo**'s.

- `icons/<slug>.png` or `icons/<slug>.jpg` on `main` is a saved copy of the picture the **Source** shows itself, so people can tell it is the same **Source**. It is served from `<baseURL>/icons/` and replaced only by hand: a changed picture might be a rebrand or a channel taken over. Nothing is hotlinked.
- The picture is the first of these that exists. It must be PNG or JPEG; one offered only as SVG or ICO counts as not existing.
  1. The icon the **Source** sets in its own catalog file: its top-level `iconURL`, else `META.repoIcon`. It counts even when it is the icon of the **Source**'s main app.
  2. The picture where people meet it: the Telegram channel's photo, or the project's own logo or app icon (the largest size offered; a website's touch icon when there is nothing better).
  3. The GitHub owner's avatar, unless it is GitHub's default generated pattern.
  4. A generated tile.
- Each **Source** in `sources.json` with a saved icon records where it came from in `iconFrom`, exactly one of:
  - `{ "catalog": "<https URL>" }`: the `iconURL`, else `META.repoIcon`, of that catalog JSON (rule 1)
  - `{ "telegram": "<handle>" }`: the `og:image` of `https://t.me/<handle>`; the image links themselves expire (rule 2)
  - `{ "image": "<https URL>" }`: that file (rule 2)
  - `{ "github": "<owner>" }`: `https://github.com/<owner>.png?size=256` (rule 3)
- A **Source** named only by a public feed has the feed's URL as its `iconFrom` catalog (see *Sources*), and `icons:check` includes it; a saved icon for it is optional.
- `iconFrom` is for people and `icons:check`; the build downloads nothing because of it. A malformed one is a config error like any other in `sources.json`. A test checks that every file in `icons/` belongs to a **Source** and has an `iconFrom`, and that every `iconFrom` has a saved icon.
- `npm run icons:check` (`scripts/check-icons.js`) notices a **Source** that changed its picture. It runs locally, never on GitHub Actions, and changes nothing in `icons/`.
  - For each **Source** with `iconFrom` it downloads the current picture and compares its SHA-256 with the saved file's. It prints one line per **Source**: `same`, `changed`, `unreachable` (with the reason) or `no iconFrom` (a saved icon without one), then the counts.
  - A changed picture is written to `.cache/icons-check/<slug>.<ext>` (`.bin` if it is neither PNG nor JPEG) for the maintainer to look at and copy over by hand. Each run first empties that folder.
  - It exits with code 1 when anything is `changed` or `no iconFrom`. `unreachable` alone is not a failure: hosts go down.
  - Requests run one at a time, `ipaReads.delayMs` apart, with the bot User-Agent and a 15 s timeout, over HTTPS only (redirects included, at most 5). A picture or t.me page may be at most 5 MB, a catalog file 40 MB (the AppTesters catalog is 11 MB). Downloads are untrusted data: hashed and saved, never decoded or run.
  - A host that answers 403, 429 or 503 is not requested again in that run. The other **Sources** that need it are `unreachable`, with the host and status as the reason.
- A **Developer Source** is made by the build, so the build saves its picture too: its owner's GitHub avatar (`https://github.com/<owner>.png?size=256`). The copy is cached in `avatars/` in the state folder, with the download dates in `avatars.json` there, published in `site/icons/` as `<slug>.png` or `.jpg`, and its **Source File**'s `iconURL` points at that copy.
  - A new **Developer Source** gets its avatar on its first run. A copy is downloaded again after 7 days.
  - A failed download keeps the cached copy and is tried again on the next run.
  - A redirect is followed only to `github.com` or `*.githubusercontent.com` over HTTPS.
  - A download is untrusted data: only a whole PNG or JPEG, 16 to 1024 pixels on each side and at most 1 MB, is kept.
  - Downloads run one at a time, `ipaReads.delayMs` apart, with a 15 s timeout. The rest wait for the next run after a 403, 429 or 503, or after 5 failures in a row (no answer or a server error).
- Any **Source** with no picture, including a newly added one, **Unclassified** and a **Developer Source** whose avatar was never downloaded, gets a generated 256×256 tile: its initial on a colour picked from its slug.
- The download links and app icons in a **Source File** point where the **Aggregate Repo** points, `fastsign.dev` included: this project hosts no IPA and replaces no icon a **Source** gives. Only an **Entry** without an icon gets one read from its IPA and served from `<baseURL>/app-icons/` (see *App icons pass*).

## IPA inspection

The IPA itself is the only trustworthy record of what a build is. An IPA is a zip, and a zip keeps its file list at the end. That list is read with HTTP range requests (tested on 40 random **Entries** across all major hosts: 40/40 worked, averaging 0.4 MB and 2 s each).

Per download URL:

1. `HEAD` gives the real size (`Content-Length`) and, from a `Last-Modified` header, `lastModified` (ISO 8601, else `null`; an upload time on GitHub, while some proxies give the fetch time). A `HEAD` that fails gives no date. GitHub needs explicit ranges (`bytes=a-b`); it rejects suffix ranges with 501. A host that ignores ranges (fastsign.dev's own builds) is read in full when the file is at most 100 MB, otherwise the IPA is recorded as failed.
2. Read the last 128 KB, find the end-of-central-directory record (and the ZIP64 records when sizes or offsets overflow), then read the central directory.
3. From the file list:
   - **Extensions**: `Payload/*.app/PlugIns/*.appex` and `Payload/*.app/Extensions/*.appex`. Record the count and names.
   - **Injected libraries** (`libraries`, which the **Fingerprint** uses): `Payload/*.app/*.dylib` and `Payload/*.app/Frameworks/*.dylib`, excluding `libswift*`.
   - `frameworks`: the names of `Payload/*.app/Frameworks/*.framework`. `bundles`: the names of the `*.bundle` folders directly in the app folder.
   - `tweakFiles`: the **Tweak Files**, each as its `path` inside the app folder, `crc32` and uncompressed `size`. These are every `.dylib` anywhere in the app except `libswift*`, and, from a tweak's own bundle, `Root.plist` and the `.strings` files in `en.lproj` or `Base.lproj`. A tweak's own bundle is any `*.bundle` that holds a `Root.plist` or has the name of one of those `.dylib` files (`YTLite.dylib` and `YTLite.bundle`, ignoring case). Apple's `Settings.bundle` and anything inside a `.framework` never count. Framework and resource bundles, and bundle `Info.plist` files, are left out, so the store stays small. An SDK's bundle that holds a `Root.plist` cannot be told apart here and counts; the *Settings bundles pass* leaves it out for a build with no tweak library.
   - `hasITunesMetadata`: whether `iTunesMetadata.plist` is at the zip's root (see *App Store facts* for the read).
   - `packedAt`: the newest file time in the whole list, as local time with no zone (`YYYY-MM-DDTHH:MM:SS`, 2-second steps). `null` when every date is zero, 1980-01-01 or not a real date.
   - The list comes from a third party, so `frameworks`, `bundles` and `tweakFiles` each keep at most 1,000 items, and a name or path over 1,024 characters is left out. Real IPAs are far below this.
4. Read `Payload/*.app/Info.plist` (4–11 KB) through its local file header, inflate it (raw deflate), and parse it as either XML or binary plist with no dependencies. Take:
   - `CFBundleIdentifier` (the real bundle ID)
   - `MinimumOSVersion`
   - `UIDeviceFamily` (1 iPhone, 2 iPad, 3 Apple TV, 4 Apple Watch, 6 Mac)
   - `CFBundleShortVersionString` and `CFBundleVersion`
   - `displayName` (`CFBundleDisplayName`, else `CFBundleName`) and `executable` (`CFBundleExecutable`)
   - `iconFiles`: the names in `CFBundleIcons` → `CFBundlePrimaryIcon` → `CFBundleIconFiles`, else in the older `CFBundleIconFiles` or `CFBundleIconFile`
   - `requiredCapabilities`: `UIRequiredDeviceCapabilities`, a list or the `true` keys of a dictionary
   - `permissions`: the names of the `NS…UsageDescription` keys, sorted. Their texts are not kept
   - A value of an unexpected type is left out. A string over 256 characters counts as missing, and each list keeps at most 100 items.

   A plist is untrusted data and one that hangs would stop the daily run, so the plist reader refuses, with its own error:

   - a file over 8 MB
   - more than 64 containers inside each other
   - more than 100,000 values. A binary plist object counts every time it is referenced, so shared references cannot multiply the work
   - more than 16 MB of binary plist strings and data, counted the same way
   - a reference loop, a non-string binary dictionary key, an XML integer over 40 characters
   - a count, length or offset that the file cannot hold, checked before anything is allocated for it

   The XML reader takes time proportional to the file's size, also when a tag, comment or declaration is never closed. No error message quotes the file. The IPA is then failed like any other broken file (see the errors table). A real Info.plist is a few KB and under 10 levels deep.
5. Read the start of the main program, `Payload/*.app/<executable>` (the `executable` from step 4), with one more range request (see *Single files*). At most 32 KB of its compressed data is downloaded (`MAIN_PROGRAM_CAP`), which unpacks to at most 1 MiB, and `macho.js` reads its load commands from that. The request asks for 34 KB at most and about 32 KB on average (most programs are bigger than the cap), so about 0.55 GB over a full re-read of 17,000 IPAs; thin programs need under 5 KB for their load commands. The record keeps `main`:
   - `loads`: the libraries the program loads, as written in it, without those under `/System/` or `/usr/lib/` and without `libswift*`
   - `encrypted`: whether it is still encrypted (`cryptid`)
   - `minOS`: the minimum iOS its own load command gives, else `null`

   `encrypted` and `minOS` are stored, never shown. A program that cannot be read gives `main: { "unread": "<reason>" }` and the record is still `ok`: Info.plist names no executable or one the zip does not have, the file is not Mach-O, its load commands go beyond the cap (also a fat file whose arm64 slice starts beyond it), or the read fails for any reason that is not host trouble. Host trouble is handled as for every other request. `main` is `null` when Info.plist was not read, and a record from before this step has no `main`.
6. Save one record per IPA in the **facts store** (the folder `ipa-facts/` in the state folder, see *The state, in the Backend* and *Facts store files*). An IPA is found by its **Facts key**, not by its raw URL: `fastsign.dev/d/<token>/<handle>/<file>` URLs carry a token that changes about daily, and the same file under another token is the same IPA. The key replaces that token with `*`; every other URL is its own key. Each record keeps the latest real URL, which is what a re-read downloads. Reading a facts file combines records that share a key (an `ok` record wins; between two `ok` records the higher **Facts version**, then the newer read; otherwise the newer attempt), so a store written before this rule migrates itself on the next run.

Every record carries `factsVersion`, the **Facts version** it was written with; a record without it is version 1. The current version is `FACTS_VERSION` (`src/facts-store.js`), 2: version 2 adds the main program (`main`) and `iTunesMetadata.plist` (`appStore`) to the version 1 facts. Records read before then stay version 1 until a seed reads them again. The daily build reads new IPAs at the current version and never reads an `ok` one again; only `seed` upgrades old records (see *Local seed run*).

### Facts store files

The store is a folder, `ipa-facts/` in the state folder, of 16 files, `0.jsonl` … `f.jsonl`, one JSON record per line, so that no file nears GitHub's 100 MiB limit as the records grow. A record goes to the file named by the first hex digit of the SHA-1 of its **Facts key**, so the files stay even whatever the URLs look like. Every file is read; compacting rewrites only the files whose content changes, so one changed record rewrites one file.

**The facts archive.** A record no known **Entry** points to is moved, not deleted (see *Failure handling*): what took hours to read stays, with the day it went missing, for a returning IPA and for later statistics. The archive is a second folder of the same shape, `ipa-facts-archive/`, written by the same code. It is split because it only ever grows: at about 1.7 kB a record, one file would reach GitHub's 100 MiB limit at about 60,000 records, and one large **Source** changing its URLs could archive 10,000 at once.

A move writes the copy before it removes the original (archiving: archive, then store; coming back: store, then archive), so a run stopped half way leaves the record in one of them or in both. A record in both becomes one again, the better of the two (an `ok` record wins, then the higher **Facts version**, then the newer attempt).

The store used to be the single file `ipa-facts.jsonl` beside it. Whatever opens the store (`build`, `seed`) finds that file and no folder, writes the records into the folder under a temporary name, renames it into place and only then deletes the old file, so a run stopped half way loses nothing. It happens on its own, on the first daily run too. When both exist the folder is the store, and the old file is left alone and reported as left over in the log.

**Damaged zips.** Some patched IPAs have wrong offsets in their zip index (seen on AppTesters builds that carry an injected dylib: Python's zipfile and `unzip -t` reject them too). They are read as far as possible instead of failing:

- A file list that starts a little later than the end record says is found by scanning for the next `PK\1\2` record that yields the expected number of entries.
- An Info.plist whose local header is not at its recorded offset is looked for in the bytes already fetched. If it is found, the build is read in full. If not, the record keeps only the facts from the `HEAD` request and the file list, and leaves everything from Info.plist (bundle ID, minimum iOS, devices, version, display name and so on) and `main` `null`, so what the **Source File** needs comes from the JSON.
- The record is `ok` with a `damaged` note, and the **Facts Summary** shows it (see *Facts Summary*). A valid header for a different file is never taken for Info.plist.

**Unchecked IPAs.** An Info.plist packed with a compression other than stored or deflate (LZMA, method 14: all 44 seen so far come from one TrollStore **Source**) is not read. The record is `ok` with an `unchecked` note and only the facts from the `HEAD` request and the file list. It is not called damaged, and it is not retried.

A build counts as verified only when its Info.plist was read (the IPA gave a bundle ID). Damaged-zip builds without Info.plist and unchecked builds stay unverified for grouping, so no **Variant ID** is pinned from the JSON's bundle ID.

**App Store facts.** Some decrypted IPAs still carry Apple's `iTunesMetadata.plist` at the zip's root, with App Store details. Each record written now has `appStore`, on damaged and unchecked builds too.

- The file is read only when the file list has it (`hasITunesMetadata`), with one `readZipEntry` capped at 128 KB, so an IPA without it costs no extra request.
- It also holds the downloader's Apple ID, name and purchase details, so only an allowlist is kept (`src/itunes-metadata.js`): `itemId`, `softwareVersionBundleId`, `itemName`, `artistName`, `artistId`, `genre`, `genreId`, `subgenres` (each only `genreId` and `genre`, at most 16, in the plist's order) and `releaseDate`. A key that is missing or of the wrong type is `null`, and so is a string over 256 characters. The file itself is never stored, logged or quoted in an error.
- `appStore` is `null` when the file is not there, is not a plist dictionary, is over the cap or cannot be unpacked. A host in trouble during the read is not a missing file: it is handled like any other (see the errors table).
- A version 1 record, `appStore: null` and `genreId: null` all mean "no genre" (unless a `genre` name the category table knows stands without an ID).

**Single files.** Any other file inside an IPA is read with `readZipEntry(name, { maxCompressed, maxBytes, partial })`, on an IPA opened with the reader's `open(url)` (its size and file list).

- It makes one range request for the file's local header and data, and a second only when the local header's extra field is over 1 KB.
- `maxCompressed` limits what is downloaded and `maxBytes` what is returned (8 MB each unless the caller says otherwise). A file over either cap is an error. With `partial` the result is instead the start of the file, as far as the caps reach; a deflated file's cut stream is inflated with `Z_SYNC_FLUSH`.
- Only stored and deflated files are read.
- Offsets and sizes from the zip are checked against the file size and the caps. A header for another file is never used, and one a little after its recorded offset is found, as for Info.plist. Its name matches as UTF-8 or latin1, because macOS zips hold UTF-8 names without the UTF-8 flag.
- A bad entry is a file error whose message never quotes file contents. Requests use the same fetch and User-Agent as the rest of the read and report host trouble the same way, so per-host queues and backoff apply.

### Passes

Some things are shared by many IPAs: a tweak's library, a settings bundle, an app's extensions and icon. A **pass** reads each distinct one once, by its key, not once per IPA. The passes run one after another, after the IPA reads, in `build` and `seed` (`src/passes.js`). Each is listed in `PASSES` in `pipeline.js`: the *Tweak files pass*, *Settings bundles pass*, *Extension types pass* and *App icons pass* below.

A pass declares:

| Part | What it is |
|---|---|
| `name` | Its budget, `passes.<name>.maxPerRun` in `config.json`, and its name in logs and reports |
| `store` | Its file in the state folder, `.jsonl` or `.json` (see *Pass stores*) |
| `keys(builds, { config })` | What there is to read. `builds` are the download URLs of every published **Entry** whose IPA has an `ok` record, newest first, each with that record. It returns `{ key, url, … }` for every place a key can be read from, the best first |
| `stale(record, item)` | Optional: true when a key that has a record must be read again |
| `read(item, helpers)` | The record's data. `helpers` give a file by its path inside the app folder (`readFile`), the opened IPA, its app folder, the state folder and the key's record so far |
| `tidy(records, { stateDir })` | Optional: called before the store is written, to delete records, and files of its folder, that are of no more use |

- **Which keys.** Keys with no record first (newest **Entry** first), then due retries, then stale records, then due weekly rechecks. A key with an `ok` record that is not stale is done, so a re-run resumes.
- **Which IPA.** A key is read from its first place. After a failure the next try uses the next place (of at most 8), so a dead link does not block a key that other IPAs hold. Places on an unreachable host are left out; a key with no other is held back.
- **Requests.** An IPA is opened once for all the keys read from it in a pass (see *Single files*). A file that cannot be opened fails all of them without a second request.
- **Budget.** `build` reads at most `maxPerRun` keys per pass per run; `seed` has no budget, as for IPAs. A pass without a budget in the config stops the run.
- **A split seed** (`seed --part i/n`, see *Local seed run*) reads only the keys of its part.
- **Politeness.** The passes use the queues, concurrency, delay, backoff, unreachable hosts, offline stop and graceful stop of the IPA reads, and the same state of each host in one run, so a pause or a skipped host carries over. Each key counts as one request for the delay between requests. When the IPA reads stopped early, no pass runs; when a pass stops early, no later one does. An interrupted `build` writes no site.
- **Failures** follow the IPA reads (see *Failure handling*): retried after 1 and 2 days, then `unreadable` and rechecked weekly. When a stale record cannot be read again, its data stays and only its next try is put off the same way.

#### Pass stores

One record per key: `{ "key": …, "status": "ok", "checkedAt": …, <the pass's data> }`. `checkedAt` is the time of the read. A failed key has `status`, `reason`, `tries`, `lastTriedAt`, `nextTryAt`, the `url` tried and `checkedAt`.

- A `.jsonl` store is one record per line; a `.json` store is one object keyed by key. Both are sorted by key.
- Records are appended as they are read, so a crash loses at most one, and the file is compacted at the end of the pass. A `.json` file cannot be appended to, so its new records go to `<file>.journal` first; whatever a crashed run left there is read with the store and folded in at the next open.
- Nothing removes a record.

#### Tweak files pass

`tweakFiles` (`src/tweak-files.js`, store `tweak-files.jsonl`) reads each distinct tweak `.dylib` once: what it loads, its install name and the strings that say what it is and which version. The IPA's file list cannot tell a main tweak from a helper; this and `main.loads` can.

- **Key** `<crc32>:<size>`, both from the file list, for every `.dylib` in a record's `tweakFiles`. It is read from any IPA that holds it. A file over 64 MiB unpacked is left out, and one over 32 MiB compressed is not downloaded and counts as a failure (the biggest in the 50-IPA sample was 39 MiB unpacked, 18 MB compressed).
- The bytes read must have the key's CRC32 and size, else the read fails.
- **Record:**
  - `sha256`
  - `names`: the file names the key is seen under in the published IPAs when it is read, at most 20. A name seen only later does not cause another read
  - `installName` and `loads`, from the load commands (`macho.js`; without system and Swift libraries, at most 100, each at most 256 characters). A path holding `/Users/` or another home path is kept only as its last part, because build paths carry people's names
  - `strings`, from the file's runs of printable ASCII, each once: the `https://` URLs (at most 20, up to 200 characters each), then strings of up to 100 characters that hold one of the file's names (without `.dylib` and a version at the end; names under 3 characters match nothing), then those holding a version number such as `1.2.3` (at most 20 of each). A run holding `/Users/`, another home path or an email address is dropped whole. The install name and load paths are not repeated here, as they have their own fields
- A file that is not Mach-O, or whose load commands cannot be read, has `sha256`, `names` and `unread` (the reason), and no strings. It is not read again.
- The file is never kept or run. Its strings are written only to the store in the **Backend**, never to a log, an error or a report.
- **Cost:** about 10,000–15,000 distinct files in the 16,933 IPAs of 2026-12-27 (estimated), 816 kB compressed on average (median 20 kB), so 9–13 GB in a full re-read, plus opening the IPAs that hold them.
#### Settings bundles pass

`settingsBundles` (`src/settings-pass.js`, store `settings-bundles.jsonl`) reads the setting names of each distinct **Settings Bundle** and keeps them as its record's `features`. Nothing shows them at present (see *Facts Summary*). A name can hold a home path, an email address, a link or an `@handle`, so whatever shows them must leave those out first.

- **Which builds.** Only a build with a tweak library: one in `libraries`. An app's SDK can ship a bundle with a `Root.plist` that looks like a tweak's (`ALBBAdress.bundle`, in an untweaked build of the 50-IPA sample), so without a library there are no Features, whatever the bundles hold. `settingsBundlesOf(facts, ignoredLibraries)` gives the bundles that count for a build, and whatever shows Features must ask it with `config.ignoredLibraries`, which are no tweak. The pass itself asks without them, so it may read a bundle of a build that has no tweak. A tweaked build of an app that has such an SDK bundle cannot be told apart, and gets its names too.
- **Which bundles.** The `*.bundle` folders that `tweakFiles` holds a `Root.plist` or an English `.strings` file of. The English files are those in `en.lproj`, or in `Base.lproj` when there is no `en.lproj`.
- **Key.** The `crc32:size` of the bundle's `Root.plist`; without one, the `crc32:size` of each English `.strings` file, in path order, joined with commas. So a bundle whose `Root.plist` is unchanged is not read again when only its strings change.
- **Reading.** At most the first 16 English `.strings` files (one over 1 MiB is not downloaded), and the `Root.plist` (at most 1 MiB). With a `Root.plist` the names come from `settingsLabels`, otherwise from `featureLabelsFromStrings` (see *Code and tests*).
- **Child panes.** An item whose `cell` or `Type` is `PSLinkCell` or `PSChildPaneSpecifier` opens the plists in the same bundle that any of its values names, with or without `.plist`. Their items follow those of `Root.plist`, breadth first, at most 3 panes deep and 20 in all. A pane that is over 1 MiB or is no plist is left out.
- **Failures.** A `Root.plist` that is no plist, or a `Root.plist` or strings file whose size or CRC32 is no longer what the facts list, fails the key, so names are never stored under another file's key. Any other failed request fails it too and it is retried.
- A key takes a request for each file read, though the delay between requests counts it as one.
#### Extension types

The pass `extensionTypes` (`extension-pass.js`, store `extension-types.json`) reads what each app extension is: a widget, a share extension, a notification service and so on. The extensions of one app stay the same across versions and **Sources**, so each is read once.

- **Key:** `<real bundle ID>/<extension folder name>` (the name without `.appex`), for example `com.example.app/ShareExtension`. A folder name holds no `/`, so the last one splits the two. Only verified builds (with a bundle ID) count.
- **Read:** the extension's own `Info.plist`, under `PlugIns/` or, if it is not there, under `Extensions/`, from the newest build holding the key. It costs one range request per key on top of opening the IPA, and at most 1 MiB is read.
- **Record:** `extensionPoint` is `NSExtension.NSExtensionPointIdentifier`, or `EXAppExtensionAttributes.EXExtensionPointIdentifier`, the only one an ExtensionKit extension (in `Extensions/`) declares. It is kept as written, and is `null` when neither is a string of at most 256 characters. `label` is what `extension-points.js` calls it.
- **Unknown identifiers** get the label `Other`. The identifier stays in the record, and the run that reads it prints it once; one not shaped like an identifier is printed as `(not shown)`, because run logs are public.
- A plist that is missing, over the cap, broken or not a dictionary fails the key, which is retried like any other.
- Measured on the facts store of 2026-12-26: 3,799 keys in 1,575 apps, so the daily budget of 500 is only for new ones. In a sample of 60 apps (141 keys, none failed): widgets 48, notification service 19, share 18, Siri 18, action 13, VPN 6, all others 19, of them 2 unknown.
#### App icons pass

`appIcons` (`src/icon-pass.js`) reads one icon per bundle ID and **Fingerprint**, into `app-icons.json` and the folder `app-icons/`. So each tweak of an app gets its own icon, and the same tweak in several **Sources** shares one.

- **Key:** `<bundle ID>|<Fingerprint key>`: the IPA's real bundle ID, and the **Fingerprint** as the **Variants** are grouped by it (`ignoredLibraries` left out). A change to `ignoredLibraries` changes keys, and their icons are read again. A bundle ID comes from the IPA, so only letters, digits, `.`, `_` and `-` are taken, at most 155 characters, not starting with a dot or a symbol; any other gets no icon.
- **Which build:** the icon comes from the key's newest verified build whose record has `iconFiles` (a version 1 record has none). When that build names no icon, nothing is read. Builds of one tweak with different icons share the newest build's.
- **Which picture:** among the PNG files directly in the app folder that `iconFiles` names (also with `@2x`, `@3x` or `~iphone`, never `~ipad`), the largest by size. A file over 4 MB is not downloaded. The picture goes through `cgbi.js`, and only the standard PNG it returns is stored; when it returns none, the next largest is tried, at most 3 in all.
- **No icon:** an icon that is only in `Assets.car`, or that cannot be converted, gives a record with `file: null` and no error.
- **Changed icons:** a key is read again when the newest build's `iconFiles` differ from the record's, in any order. A redrawn icon under the same names is not noticed. A re-read that finds no picture keeps the one already stored.
- **Record:** `{ file, url, iconFiles, tint }`: the PNG's name in `app-icons/` or `null`, the build last read, the newest build's icon names (also when a dead link made an older build give the picture, so it is not asked for on every run), and the picture's tint.
- **Tint** (`tint.js`): worked out from the stored PNG when the store is written, for each record with a file and no `tint`: a new or changed picture, and records from before tints, with nothing downloaded. At most 64×64 pixels are sampled and transparent ones skipped. It is the average of the most common strong colour (saturation of 25% or more, neither near-black nor near-white), else the average of all opaque pixels, darkened until white text on it has a contrast of 3:1. A picture with no opaque pixel, or one that cannot be read (broken or interlaced), gets `tint: null` and is not tried again.
- **File name:** `<crc32>-<size>.png`, the CRC32 and uncompressed size (both decimal) that the zip's file list gives for the picture used, the identity a **Tweak File** has. Keys with the same picture share one file, which is written once. A downloaded file that does not match the list fails the key. CRC32 is not a secure hash: an IPA made to collide could give another key's app its picture.
- **Clean-up:** whenever the store is written, records whose key has no `|` (kept by bundle ID alone, before 2026-12-28) are dropped, and then every file in `app-icons/` that no record names, such as their icons or a replaced picture, is deleted. The new keys are read like any others, within the budget.
- **In the output:** see *Source File format*. A build writes `site/app-icons/` from nothing and copies only the icons an app uses; with none, the folder is not made.
- **Cost:** per key, the requests of an IPA read without the `Info.plist` and main program, plus one for the picture: about 3.7 requests and 0.46 MB. The local seed of 2026-12-28 has 4,383 keys (3,333 bundle IDs): some 16,000 requests and 2 GB, and at most about 140 MB of PNGs in the **Backend** (median 8 kB, mean 31 kB as stored in the zips; step 02's sample). At 200 a run the backlog takes 22 daily runs; a `seed` reads it at once.

### Budget and politeness

- `ipaReads.maxPerRun`: 1,000 on GitHub Actions; no limit for the local seed run.
- Concurrency per host: 6 for `github.com` release assets, 2 for everything else, plus a short delay between requests (`ipaReads.delayMs`).
- These limits are per computer. A seed split over two computers on two networks (`seed --part`, see *Local seed run*) asks a host at twice the rate in all, as the first seed did on two computers.
- A generic User-Agent (`ipa-sources-bot`) that carries nothing personal.
- Feeds and IPAs share one polite fetcher (`polite-fetch.js`). The concurrency and delay above and the host rows under *Failure handling* apply to both, and one set of these rules can serve both, so a host that has feeds and IPAs has one pause. IPA inspection uses the rules, and feeds are read with the fetcher's `get`, which keeps its own set, shared by all feeds of a run:
  - It asks over HTTPS only and never a URL with a login, redirects included, and each hop goes by its own host's rules. The caller gives the largest body and the most redirects.
  - A 403, 429 or 503 pauses the host and `get` then asks again. Any other answer is returned as it is. A host that is skipped, unreachable or cut off by the offline stop is an error.
  - A `label` stands for the URL and host in every log line and error, for a feed whose address is private. The **Feed Collector** gives the slug.
  - A feed must not hold the daily run. Its limits are 40 MB and 5 redirects, one request at a time, and it gives up on a host that keeps answering 403, 429 or 503, or not at all, after about 5 minutes (backoff of at most 2 minutes, and the offline stop after 5). Any other error, a 500 or 502 included, fails the feed for the run without a retry. A host given up on is skipped for the run's other feeds too.
- An **Entry** whose IPA has not been read yet is published as **unverified** (see *Variants*).
- The passes have their own budgets and follow the same rules (see *Passes*).

### Failure handling (local seed run and Actions alike)

| Situation | Behaviour |
|---|---|
| Every host failing at once (no internet) | Retry every 60 s for up to 15 min, then stop cleanly: "Stopped: no internet. Run the same command to resume." |
| One host returns 429/403/503 | Back off **that host only**: honour `Retry-After`, otherwise wait 1, 2, 4… minutes up to 30. Other hosts continue. Still blocked after about 60 min: skip that host for the rest of the run and report it. A rate limit never marks a host unreachable. |
| One host gives no answer (connection refused or timed out) while the internet works | After `hostBackoff.unreachableAfterTries` (3) tries, spaced by the backoff above, skip the host. "The internet works" means another host answered in the last 5 minutes, or a `HEAD` to `aggregateURL` gets any answer. Its files get no record, so they are not blamed. **A host that has not answered at all in this run** is marked **unreachable** in `hosts.json` and its URLs are skipped for `hostBackoff.recheckAfterDays` (7) days. **A host that did answer in this run** (a finished read, or any HTTP status, a 429 too) had a passing fault: it is skipped for the rest of this run only, nothing is written to `hosts.json`, the report lists it under *Hosts skipped this run* with the reason, and the next run asks it as usual. The first answer from an unreachable host clears it. `--recheck-hosts` forgets the saved state (for example on another network or a VPN). |
| One file is broken (404, not a zip, no Info.plist) | Record `failed` with the reason and the try count. Retry after 1, then 2 days. After `ipaReads.maxTries` (3) mark it `unreadable` and recheck it every `ipaReads.recheckAfterDays` (7) days, forever; a failed recheck stays `unreadable`, a good one makes it `ok`. That **Entry** stays unverified meanwhile and is listed in the report. |
| An upgrade fails (the URL already has an `ok` record below the current **Facts version**) | A failure never replaces facts that exist: the old record stays as it is, with no try count, and the next `seed` tries again. A read that succeeds but no longer gets the bundle ID the old record has (a damaged or unchecked IPA) counts as failed too. The seed report lists these with their reasons. A host in trouble is handled as above. |
| Ctrl+C or sleep | First Ctrl+C: finish in-flight reads, save, exit. Second Ctrl+C: exit at once. |
| No known **Entry** points to a record's IPA any more | The record is kept, with `missingSince` set to the day the build first found it missing; if the IPA comes back the field is removed. After `ipaReads.pruneAfterDays` (30) days missing, the build moves the record to the facts archive (see *Facts store files*). Known means every **Entry** listed today or kept in the **Entry** archive, except those from an excluded origin. `unreadable` ones count too, so their records are never pruned and then read again as new. Since a listed **Entry** stays in the **Entry** archive, records go missing only when an origin is excluded, or for **Entries** that left before the archive kept them. Only the daily build marks and archives, after the sanity check passed (never `seed`), and only records that change are rewritten. A short outage of one upstream feed therefore costs nothing. |
| An IPA with an archived record is known again | `build` and `seed` move its record back to the facts store before they choose what to read, so it is not downloaded again. |
| Crash mid-write | During a run the facts store is append-only: one JSON line per result, written right away to its file. An unparseable last line is ignored on the next start. At the end of each run (and in `seed:upload`) it is compacted: the latest record per URL is kept and each file's lines are sorted by URL, so git stores only small daily differences. |

Re-running the same command resumes: URLs already `ok`, and `unreadable` ones not yet due for their weekly recheck, are skipped. The one exception is that `seed` reads `ok` records below the current **Facts version** again. Work order: never-tried URLs, then due retries, then upgrades (`seed` only), then due rechecks. A live progress line shows: done / total · failed · paused hosts · estimated time left, under "IPA reads" or the pass's name, followed by the part in a split seed (`IPA reads (part 1 of 2)`).

### Local seed run

- `npm run seed`: runs *Collect* (see *Pipeline*) without the comparison with a previous count, and inspects, with no per-run limit, every IPA of its **Entries** and of the ones only the **Entry** archive has (none from an excluded origin; `seed` reads the archive and does not write to it), including each `ok` one below the current **Facts version**, then runs every pass with no limit (see *Passes*). An IPA in the local facts archive is moved back to the store instead of read. An old record stays in use until the new one replaces it, so a re-read stopped half way loses nothing. The first one (2026-12-21/22) took about 9 hours across two computers, at about 100 GitHub reads a minute; its results are in [docs/aggregate-repo.md](aggregate-repo.md). It writes the facts store and `hosts.json` under `.cache/_state/` (gitignored), and at the end of every run `.cache/seed-report.md`: this run's counts, where every IPA stands (ok, damaged, failed, unreadable, never tried), how many `ok` records are still below the current **Facts version**, a per-host table of what is left (those included), one line of counts per pass, unreachable hosts, upgrades that failed this run, and every failed or unreadable IPA with its reason.
- **Which Backend.** The seed commands read its `owner/name` from `BACKEND_REPO`, in the environment or else in a gitignored `.env` in the repository folder (the environment wins). It is checked like a config value: missing, or not `owner/name`, stops the command before any git call with a message that does not repeat the value. The name is never written into `config.json`, a log line or a report: it is taken out of git's own error messages too. The remote is `https://github.com/<BACKEND_REPO>.git`, reached with the user's own git login (but see `BACKEND_DIR`).
- The commands keep a clone of the **Backend** in `.cache/backend` (see *State folder sync*) and move state between it and `.cache/_state`. Which files move, and how two copies are merged, comes from the state-file list (see *Code and tests*): today the facts store, its archive, the **Entry** archive and every pass store go both ways and `bridges.json` only comes down, so a local seed can read private feeds. `hosts.json`, the avatars and `variants.json` are never copied into `.cache/_state` or out of it (the clone, being a full one, holds them).
- **The user's own clone (`BACKEND_DIR`).** Optional, read like `BACKEND_REPO`: the path of an existing clone of the **Backend**, relative to the repository folder unless absolute. The commands then use it instead of `.cache/backend` and never clone. It is meant for a user whose HTTPS login cannot see the **Backend**: its `origin` is used as it is (SSH, say) and never rewritten. It should be a clone used for nothing else.
  - Checked before any network call, and a failure stops the command (`seed` too, which would otherwise continue from the local store). The folder must exist and be a git clone. Every URL of its `origin`, push URLs included, must be the GitHub repository `BACKEND_REPO` names: `https://github.com/o/n`, `git@github.com:o/n` or `ssh://git@github.com/o/n`, with or without `.git`, ignoring case and credentials. SSH host aliases are not accepted.
  - Nothing of the user's is discarded. The command stops if the clone has uncommitted changes (to any tracked file, or an untracked file among the state files, ignored ones too), or commits on `main` (or a detached `HEAD`) that are on no `origin` branch. Other untracked files are left alone. The messages name neither the repository nor the folder.
  - Line endings: whether the clone has changes is judged with its own settings, and after a pull every file is written anew, so state is read byte for byte even from a clone made with `core.autocrlf`.
  - When a command ends, the clone holds only what was committed and pushed: its own uncommitted files and a commit whose push failed are dropped (the results stay in `.cache/_state`). A command killed while writing leaves them, and the next one stops and says so.
  - Commits there carry the `user.name` and `user.email` git resolves in the repository folder (local, else global), set in git's environment for the seed only; no git config is written. Variables already set win, and with no identity git's own behaviour applies. Without `BACKEND_DIR`, commits are made as before.
- When two facts records meet, an `ok` one wins; between two `ok` records the higher **Facts version**, then the newer read; otherwise the newer attempt. Records that share a **Facts key** are combined. Of two records of the same read, the **Backend**'s is kept, with the build's `missingSince`. A seed never prunes. A store still in its old single file, local or in the **Backend**, is moved into the folder.
- `npm run seed:download`: merges the **Backend**'s facts, both archives, pass stores and `bridges.json` into `.cache/_state` and pushes nothing. It says `Merged N IPA records from the Backend (now M).`, or that the **Backend** has no IPA records yet.
- `npm run seed` does the same merge at the start of every run, so an IPA that the **Backend** already has a record for is read again only for a newer **Facts version** (or a due retry or recheck), and a seed continues on another computer after a fresh clone. If the **Backend** cannot be reached, the seed says so and continues from the local store (an empty store starts from scratch). `--no-download` skips the merge, needs no `BACKEND_REPO` or `BACKEND_DIR` and makes no git call; for a clean re-read, delete `.cache/_state/ipa-facts/` and pass `--no-download`.
- **A split seed.** `seed --part i/n` lets `n` computers (2 to 16; `i` from 1 to `n`) read different things, so a long re-read finishes about `n` times as fast. The value is checked first: anything else stops the command before any network or git call.
  - **The rule** (`src/seed-part.js`): the first 32 bits of the SHA-1 of the **Facts key** (the hash that also picks the facts store file), modulo `n`, plus 1. A pass key is hashed the same way. So every computer puts an IPA or a key in the same part, whatever day's token its URL carries, the parts never overlap and together hold everything. All computers must run the same code.
  - **IPAs.** Only the part's IPAs are read. Order, retries, rechecks and upgrades are as without `--part`. Records moved back from the facts archive cost no request, so all published ones are moved, not only the part's.
  - **Pass keys.** Each pass reads only the part's keys. It finds them in the facts of every IPA the computer holds, its own part's or not. So a computer knows the keys of another part's new IPAs only after that computer uploaded.
  - **Two rounds.** Each computer runs `seed --part i/n`, then `seed:upload --part i/n`. When all have uploaded, each runs the same two commands again: the seed merges the **Backend**, finds no IPA left in its part and reads its part of the remaining pass keys.
  - **Leftovers.** What one network cannot reach stays unread, because no other computer asks for it in its part. A seed without `--part` afterwards, on any computer, reads what is left.
  - A key is read from the best place its computer knows at the time. Where builds differ under one key (the names a tweak file is seen under, and the strings matched by them; the newest build with an icon), a split seed can record an older build's data than one computer would.
  - The report and the progress line name the part, and the report's counts cover only it.
- `npm run seed:upload`: pulls the **Backend**, merges the local facts store, facts archive, **Entry** archive and pass stores into it (merge rules under *Code and tests*) and pushes it (see *State folder sync*). Two computers may upload in any order, also at the same moment: the push that loses is merged and pushed again. It refuses, and pushes nothing:
  - a local store that is still the old single file (it says to run `seed` once first), or an empty one
  - while some IPAs were never attempted (of the saved repo.json's **Entries** and the local **Entry** archive's); it says how many remain, and `--force` overrides. With `--part i/n` only that part's IPAs count; everything local is uploaded as always. Failed IPAs still waiting for a retry do not block it, because the daily runs retry them.
  - a **Backend** with no `variants.json`: it has not been filled from `publish` yet, or `BACKEND_REPO` names another repository
- No seed command writes this repository or its `publish` branch.

## App Store lookup

The daily build (not `seed`) asks Apple's public lookup API about the real bundle IDs in the facts of every IPA it knows ([ADR-0006](adr/0006-app-store-lookup.md), `app-store.js`), never a derived **Variant ID** or the JSON's ID. Of the answers, a **Source File** uses only the genre, as a `category`, and the screenshots (see *Source File format*). An ID that is not letters, digits, `.`, `_` and `-` (at most 255) is not asked.

- **Due**: every bundle ID with no record, at once; and a record 30 days (`appStore.recheckAfterDays`) after `checkedAt`, oldest first, at most a thirtieth of all records per run (at least `appStore.minRechecksPerRun`, 200).
- **Requests**: `https://itunes.apple.com/lookup` with up to 100 comma-separated IDs (Apple answered `502` to every request with 200 bundle IDs, and took 150) (`appStore.idsPerRequest`). An app found before is asked by `id=` (its `trackId`) in the storefront it was found in. The others are asked by `bundleId=`, matched whatever the case, in `us`, then for what is still missing in `cn`, `jp` and `kr`.
- **Politeness**: one at a time, 3.5 s apart (`appStore.delayMs`). A failed one (no answer, another status than 2xx, over 20 MB, not JSON, no `results` list) is retried once after 30 s (`appStore.retryAfterSeconds`). If it fails again its records stay as they were and are due next run; after a second 403, 429 or 503 nothing more is asked in that run. A lookup never fails the run.
- **Records** (`app-store.jsonl`, one line per bundle ID, sorted):
  - found: `{ key, status: "ok", checkedAt, firstFoundAt, storefront }` and, of the answer, only `trackId`, `trackName`, `artistName`, `artistId`, `sellerName`, `primaryGenreId`, `primaryGenreName`, `genreIds`, `version`, `minimumOsVersion`, `releaseDate`, `currentVersionReleaseDate`, `price`, `currency`, `averageUserRating`, `userRatingCount`, `contentAdvisoryRating`, `trackViewUrl`, `description` and `screenshotUrls` (iPhone only), each with its type and length checked
  - found before and no longer returned: the same record with its last facts and `missingSince`, which goes when it comes back
  - found nowhere: `{ key, status: "missing", checkedAt }`, only after all four storefronts answered
- The run report has one line: requests made, bundle IDs found and missing, requests failed and why.

## Variants

### App

Within one **Source**, **Entries** that share a bundle ID form an **App**. The bundle ID used is the **real** one from the IPA's Info.plist when known (the IPA wins over the JSON), otherwise the JSON's `bundleIdentifier`.

### Fingerprint

Within one **App**, **Entries** with the same **Fingerprint** are the same **Variant**. The **Fingerprint** is made of two things:

- the set of injected library names, normalized: basename, lowercase, `.dylib`, digits and punctuation removed (`NXTikTok-1.0.dylib` → `nxtiktok`). Libraries on the `ignoredLibraries` list in `config.json` (generic sideload helpers such as `zxpluginsinject`, `libsubstrate`, `sideloadkeychainfix`, `cachefixpatch`, `sideloadbypass`, `filepickerfix`, `stopreviews`, `fixcrash`) are left out.
- whether the IPA has any extensions (yes or no; the count and names are not used).

Consequences, all deliberate:

- A "No Plugins" build is its own **Variant**, even when only its file name says so.
- Builds of one tweak made for older iOS ("YTKACE … iOS 15+") have the same libraries, so they become **versions of the same Variant**. AltStore and SideStore then pick the right one per device through `minOSVersion`.
- A tweak that adds or renames a library becomes a new **Variant**. This errs towards splitting, on purpose: a wrong merge could hand someone a different tweak as an "update".
- Library names the run has not seen before are listed in the report, so `ignoredLibraries` can grow.

**Unverified Entries** (IPA not read yet, or its Info.plist not read) are grouped by their **exact** name within the **App**, and their **Variant IDs** are provisional (not pinned). When the IPA is read later, the **Entry** joins its **Fingerprint**'s **Variant**.

Manual overrides in `variant-overrides.json` (a list on `main`, edited only by the maintainer) can merge or split **Variants** for the rare cases the rule gets wrong. A missing file means no overrides. An override names a **Source** by its slug, which may be a **Developer Source**. The build stops on a `sources.json` that still has a `variantOverrides` key, so an override is never silently ignored:

- `{ "source": "<slug>", "bundleID": "<real ID>", "merge": ["<Fingerprint>", "<Fingerprint>"] }`: these **Fingerprints** become one **Variant** (it takes the first one's ID).
- `{ "source": "<slug>", "split": ["<download URL>", …], "as": "<label>" }`: these **Entries** form their own **Variant**.

A **Fingerprint** is written as the sorted library names joined by `+` (or `none`), then `|ext` or `|noext`, for example `ytabconfig+ytkace|ext`. The report shows it for every new **Variant**.

### Variant ID

- **Real-ID keeper**: per **App**, one **Variant** keeps the real bundle ID unchanged, so AltStore can install it (AltStore rejects an IPA whose bundle ID differs from the source's). It is the **Variant** with the most **Entries** when the **App** first has a verified **Variant**, and it is **pinned forever**. An **App** with one **Variant** always uses the real ID.
- Every other **Variant** gets `<real ID>.<tweak>[-<maker>]`, for example `com.burbn.instagram.instarocketcracked-nowesr1`:
  - `<tweak>` comes from the name of the newest **Entry** of the **Variant** when it is first seen. Words that only repeat the bundle ID are dropped ("YouTube (YTPlus 6.0.3)" on `com.google.ios.youtube` gives `ytplus`), and so are repeated words.
  - When nothing is left, `<tweak>` comes from the **Fingerprint**: the library names, or `no-extensions` / `unmodified` when there are none.
  - `<maker>` is added only when a name from the `makers` list in `config.json` is found in the library names or the **Entry** name (for example `blatants`, `nowesr1`, `ipavault`, `sa1y0miii`, `mrdrvt99`). It is never guessed, and never repeated if `<tweak>` already contains it.
- Normalization:
  1. NFKD, strip accents
  2. lowercase
  3. remove version-like tokens (`1.2.2`, `v9.51.1`, `b24`, `beta 24`, `build 10`)
  4. anything not `a–z`/`0–9` becomes `-`; collapse and trim `-`
  5. at most 40 characters for the suffix
  6. still empty → `variant`
  7. a clash inside the same **App** → `-2`, `-3`…

  Lowercase output also avoids the `Beta` suffix checks in Feather, Ksign and BariStore.
- **Pinned**: the **Variant** registry (`variants.json` in the state folder) maps (Source slug, real bundle ID, **Fingerprint**) to its **Variant ID**, records which **Variant** keeps the real ID, and lists each **Variant**'s current **Entry** download URLs. A **Variant** that disappears from the **Aggregate Repo** stays in the registry, so its ID is never reused. A **Variant ID** is computed once, then always looked up. If the **Fingerprint** rules change (for example `ignoredLibraries` grows), existing **Variants** carry their **Variant ID** over through **Entry** membership: the new group inherits the ID of the old, now-absent **Variant** that holds most of its **Entries**.
- **Provisional IDs**: before any build of an **App** is verified, its largest name group borrows the real ID; other unverified groups get a derived ID computed from their name. Neither is stored.

### Versions inside a Variant

- Sorted newest first by `versionDate`; ties keep the order of *What is published*: `repo.json`'s, and an **Entry** only the archive has loses to a listed one. Every **Store** treats the first version as the latest.
- When a version repeats (same `version` and `buildVersion`), only the first after sorting is kept. AltStore rejects a source with duplicate versions inside one app.

## Source File format

`sources/<slug>.json`, pretty-printed. It keeps the **Aggregate Repo**'s hybrid AltStore + ESign shape, so every reader keeps working.

Top level:

- `name`: the **Source** name
- `identifier`: `<identifierPrefix>.<slug>`. It must be unique per file: Feather and BariStore treat a repeated `identifier` as the same source.
- `subtitle`: the kind of **Source**, for example "Telegram channel"
- `description`: written by the build, never by hand: "Apps from <name>, <kind>: <n> apps, builds checked from their IPAs and unchecked ones marked. Updated daily by <host of baseURL> from Alan’s Gigantic Repo and feeds." `<n>` counts the file's published apps; `<kind>` is "a Telegram channel", "a repository", "a website", "a developer’s own releases" or "mixed Sources" (**Unclassified**)
- `tintColor`: six hex digits from the published **Source Icon**: a PNG's colour, worked out as for app icons (`src/tint.js`), or a generated tile's own background. Left out for a JPEG (it is not decoded), for a PNG that cannot be read, and when `sources.json` sets its own `iconURL`
- `sourceURL`: `<baseURL>/sources/<slug>.json`
- `iconURL`: `sources.json`'s `iconURL` if set, otherwise the **Source**'s published icon (see *Source icons*)
- `website`: the **Source**'s homepage or channel link if known
- `META`: `{ repoName, repoIcon }`
- `news`: `[]`
- `apps`: one entry per **Variant**, in the order of each **Variant**'s newest date, newest first

Each app (**Variant**):

- `name`: from the newest **Entry**. Name clashes inside one **Source File** are resolved by appending the first differing fact: "(No Plugins)", a tweak library name, or the maker.
  - Small labels are added: "(TrollStore)" when the **Source**'s text says TrollStore or jailbreak only (in the name, subtitle, description or file name, for example `_TS`), and "(iPad)" or "(Apple TV)" when `UIDeviceFamily` lacks iPhone.
  - Names are otherwise left as the **Source** wrote them.
- `bundleIdentifier` and `bundleID`: the **Variant ID**
- `iconURL` and `icon`: the newest **Entry**'s `iconURL`, else its `icon`. Only when the **Entry** has neither as an http(s) URL, they are the stored icon, `<baseURL>/app-icons/<crc32>-<size>.png` (see *App icons pass*), looked up by the bundle ID and **Fingerprint** of the **Variant**'s newest verified build. A **Variant** with no verified build gets none. A **Source**'s own icon is never replaced. An app with no icon from either is left out (see *Validation*)
- `developerName`, `subtitle`: from the newest **Entry**, unchanged
- `category`: always one of AltStore's eight lowercase values (`developer`, `entertainment`, `games`, `lifestyle`, `photo-video`, `social`, `utilities`, `other`), or absent (decided 2026-12-27). Never a free-form genre: AltStore, SideStore and BariStore would file the app under Other. The first of these that gives one (`src/category.js`, which holds the genre table):
  1. the App Store genre in `iTunesMetadata.plist` of the newest build of the **Variant** that has one
  2. the genre of the same **App** (real bundle ID) across all **Sources**: the newest build's with a plist genre, else the primary genre of its *App Store lookup* record (a `missing` record has none; an app the store stopped returning keeps its last one). An unverified **Variant** has no real bundle ID, so it skips this
  3. the newest **Entry**'s own `category`, trimmed and lowercased, when it is one of the eight or an alias: `game`; `photo & video`, `photo and video`, `photo`, `video`; `utility`, `tools`; `social networking`; `developer tools`. Any other non-empty value becomes `other`, and the run report counts what was written

  A genre is mapped by its number, else (with no number) by its English name; an unknown number is `other`, game subgenres 7001 to 7019 are `games`, and an unknown name with no number is no genre
- `tintColor`: six hex digits without `#`, on every app. It is the newest **Entry**'s, unless that is missing, unusable or `000000` (which the **Aggregate Repo** writes for every app). Three digits are widened (`f80` → `ff8800`); eight are left out, because AltStore reads them as ARGB and Feather as RGBA. Else it is the `tint` of the stored icon (see *App icons pass*) of the **Variant**'s newest verified build, also when the app shows the **Source**'s own icon. Else `000000`
- `screenshots` and `screenshotURLs`: from the newest **Entry**, rewritten into one shape (see [store-compatibility.md](store-compatibility.md)). When the **Entry** has none that can be used, they are Apple's: the `screenshotUrls` of the found **App Store** record (see *App Store lookup*) of the newest version's real bundle ID, from its IPA facts, at most 10, as iPhone screenshots only. An unverified app gets none. They show the App Store app, not the tweaked build:
  - `screenshots` is `{ iphone: [...], ipad: [...] }`. Each item is a URL, or `{ imageURL, width, height }` when both sizes are whole numbers from 1 to 32767 (AltStore reads them as Int16).
  - an iPad screenshot without a size is left out: AltStore and SideStore reject the whole source for one
  - `screenshotURLs` lists the iPhone URLs (Feather and Ksign show only this field). It is the **Entry**'s own `screenshotURLs` when it has no iPhone `screenshots`
  - an item that is not an http(s) URL is left out, and an empty field is not written
- `localizedDescription`: the **Facts Summary** of the newest version, then the newest **Entry**'s cleaned description
- `versions[]`, newest first, each with:
  - `version` and `buildVersion`: from the IPA's Info.plist when known (AltStore refuses an install whose version differs from the source's), otherwise from the JSON; `buildVersion` only when known
  - `date`: `YYYY-MM-DD`, or whole seconds in UTC (`2026-12-21T10:20:30Z`). Fractional seconds are never written: AltStore and SideStore cannot read them
  - `downloadURL`
  - `size`: the real `Content-Length` when known
  - `minOSVersion`: from the real Info.plist when known
  - `localizedDescription`: that build's **Facts Summary** followed by its own cleaned description
- legacy top-level fields filled from the newest version: `version`, `versionDate`, `versionDescription`, `downloadURL`, `size`, `minOSVersion`, `fullDate`, `type`

### Validation (one bad app must not break a whole Source File)

AltStore, SideStore and Feather fail the **entire** source if any one app is invalid. So every app is checked before writing:

- required non-empty strings: `name`, `bundleIdentifier`, `developerName`, `localizedDescription`
- `iconURL` must be a valid URL: the **Entry**'s, or else the stored one (see *Source File format*), so an app whose **Entry** has no icon is published once its icon has been read. The run report counts the apps published this way
- each version needs a string `version`, a `date` as `YYYY-MM-DD` or `YYYY-MM-DDTHH:MM:SS` with `Z` or `±HH:MM` (no fractional seconds), a valid `downloadURL` and an integer `size`
- `minOSVersion` must be a string
- `tintColor`, when present, must be six hex digits
- the file's own `description` must be a non-empty string and its `tintColor`, when present, six hex digits. The build makes both, so a failure stops the build
- `screenshotURLs`, when present, must be URLs; `screenshots`, when present, must be `{ iphone, ipad }`, with a size on every iPad screenshot
- `category`, when present, must be one of the eight values (see *Source File format*)
- no `marketplaceID`
- at least one version

Safe repairs are made first (percent-encode URLs, turn numeric versions into strings, drop fractional seconds, widen three-digit tint colours, rewrite screenshots). An app that still fails is left out and listed in the report.

### Facts Summary

At the top of each description: the warnings that apply, then the facts, then a footer saying how far the IPA was read. Built by `source-file.js` (the layout) and `summary-facts.js` (the tweaks and their versions).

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

- `⚠ Not yet verified; details below are the Source's` on an unverified build. An IPA marked `unreadable` has `⚠ Could not be verified (<reason>; rechecked weekly); details below are the Source's` instead.
- `⚠ Unchecked: Info.plist is packed with LZMA, which is not read here; details marked "Source says" are not from the IPA` on an unchecked IPA.
- `⚠ Damaged zip: <what is wrong>. It may not install.`
- `⚠ Source says: TrollStore/Jailbreak only`
- `⚠ Not made for iPhone` when `UIDeviceFamily` lacks iPhone.
- The changed bundle ID note (the second line above) on each **Variant** with a derived **Variant ID**, provisional ones included. Never on the real-ID keeper or a provisional real ID. It names AltStore and SideStore only, the **Stores** that check the bundle ID (see *Store compatibility notes*).

**Facts:**

- `• Tweaks:` the main tweaks: the injected libraries, without the ignored ones and without helpers, each with its version where one is known; `none (unmodified app)` when there are no libraries. It is what tells two builds apart when their names match.
- `• Bundle ID:` the IPA's own bundle ID, which the app has once installed, also on a **Variant** with a derived **Variant ID**. With a **Shared Bundle ID** it shows which installed app this one would replace. No line when Info.plist could not be read. It is third-party text, so line breaks and control characters in it become spaces.
- The iOS line: minimum iOS, device families and, for a build with extensions, `uses N App IDs` (one for the app and one per extension), leaving out what is not known. A free Apple ID can register 10 App IDs in 7 days, so the count can decide whether an install works. With neither minimum iOS nor devices known, the line is `• Uses N App IDs`. When Info.plist could not be read (damaged or unchecked), the minimum iOS comes from the JSON, marked `(Source says)`.
- An unverified or unreadable build has only the iOS line, from the JSON.

**From the passes.** Only the Tweaks line uses a *Passes* store, the tweak files pass's, and only for a build with version 2 facts, as far as the pass has read its keys. Otherwise it lists every injected library by name, without a version.

- **Helpers.** A helper is a library that another tweak loads (that tweak's `loads` in the *Tweak files pass*) and the app does not (the record's `main.loads`); the two are compared by file name. An ignored library is no tweak, so what it loads stays. A library nothing is seen to load stays, because it may be loaded by a framework, an extension or at run time. Nothing is left out when the main program was not read, or when every library would be. Every other tweak is listed: there is no maker-patch rule.
- **Tweak versions** come from the pass's `strings`: a version of two to four numbers written right after the library's own name (`YTLite 5.2`, `YTLite v5.2`, `YTLite-5.2`, `YTLite (5.2)`, `YTLite version 5.2`), ignoring case. A tweak holds many other versions, so none is shown when two differ, and the app's own version never counts. URLs are not looked at. A name under 3 characters, or one that already ends in a version, gets none.

**Collected but not shown** (the maintainer, 2026-12-28): the feature names of the **Settings Bundles**, what the extensions are and whether a **Tweak File** changed between two builds mean little to most people installing an app. The reads and the **Backend**'s data stay, for another use such as app pages on the website.

**Footer:** `✔ Verified from the IPA · <host of baseURL>`, or `✔ Partly verified from the IPA (file list only) · <host of baseURL>` when Info.plist could not be read (damaged or unchecked). An unverified or unreadable build has none.

Load paths and tweak strings come from third-party build machines and can name people, so no load path is ever shown, and of a tweak's strings only a version number. The size is not listed: a **Store** shows it from `size`.

## Outputs on the `publish` branch

```
site/index.html            list of Sources, filters, checkboxes, bulk-import text, Store compatibility notes
site/styles.css, app.js, logic.js, favicon.svg   the page's stylesheet (compiled by Tailwind), scripts and tab icon
site/index.json            run summary + one record per Source
site/sources/<slug>.json   one Source File per Source (including github-<owner>.json and unclassified.json)
site/icons/<slug>.png|jpg  one icon per Source (Developer Sources: a copy of their GitHub avatar)
site/app-icons/<crc32>-<size>.png  the app icons Source Files use in place of a missing one (absent when none)
wrangler.jsonc             the Worker config, copied from deploy/
```

- The branch holds nothing else: the run's state is in the **Backend**. A `_state/` folder left from before the move is deleted by the workflow's next commit; it stays in the branch's history.
- Only `site/` is served (the Worker's `assets.directory`). A build writes `sources/`, `icons/` and `app-icons/` from nothing, so a removed **Source** disappears. A build removes the `index.html`, `index.json` and `sources/` that builds before the move left at the root; the sanity check reads the old root `index.json` once if `site/index.json` does not exist yet.
- `index.json` contains `generatedAt`, the **Aggregate Repo**'s **Entry** count, and per **Source**, in the order under *Sources*: `slug`, `name`, `kind`, `url`, `apps` (**Variants**), `entries`, `unverified`, `trust` (the **Trust Level**), `trustReason` (its reason, `null` when none), `cautionReason` (`null` unless Caution; kept for older readers), `icon` (the published icon's path relative to the site root, such as `icons/ipavault.jpg`; `null` for a **Source** with no published icon), `lastRead` (the newest last good read, as `YYYY-MM-DD` from `upstreams.json`, among the inputs that list any of the **Source**'s **Entries**, by the **Entry** archive's `from`: the feeds in `feeds.json`, and the **Aggregate Repo** for an **Entry** its last good read still listed (`lastSeen` not older than that day); a 304 is a good read; `null` when no input does, as for a **Source** whose **Entries** are all archived).
- `index.html` (static; every row is written into the HTML, so it needs no data request). Built on 2026-12-22. Light theme, for a first-time visitor:
  - a short introduction, three steps, and a card defining **Source**, Apps, Versions (the **Entry** count), Unverified, Developer, Mixed and the **Trust Levels**
  - a table of **Sources**: checkbox, icon and name ("Not updated since <date>" under the name when `lastRead` is more than 14 days before `generatedAt`; nothing is removed), **Trust Level** (Verified blue, Trusted green, Unverified grey, Caution amber with its reason under the name, cut to two lines; Standard unlabelled). A badge with a reason is a button: a mouse hover, a tap or a click opens the reason in a popover under it, which closes on scroll, type, apps, versions, unverified, URL with a copy button. Below 1024 px each row becomes a card and a "Sort by" list replaces the column headers
  - the Unverified pill is green at 0, red at the highest count of all **Sources** (filters don't change it), amber between
  - default order: by **Trust Level**, best first, then by app count, highest first; **Unclassified** is last under every sort. A header click sorts, the next reverses, the third returns to the default
  - filters: type (Telegram, Repository, Website, Developer, Mixed; none pressed shows all), "Verified or Trusted only", "No unverified only", minimum apps and versions, and a search over name and URL. A search without a `/` looks at the URL's file name only, because every URL starts the same
  - the filters and the sort are kept in the URL hash
  - "Select all" ticks the rows shown; rows hidden by a filter stay ticked and the count says how many are hidden. "Clear selection" unticks everything. The ticked URLs form a one-per-line list for BariStore's bulk import (up to 500 per import), with a floating "Copy list" button while the list is out of view
  - the **Store** compatibility notes, a note on what a **Developer Source** is and that **Unclassified** mixes **Sources**, the **Entry** count and the last update time
  - subtle hover and fade effects, off under `prefers-reduced-motion`
  - no request to another site: the Content-Security-Policy is `default-src 'none'` plus `'self'` for the stylesheet, scripts and images, and nothing is inline. Every third-party string is escaped
- The page's code is in `src/page/`. The build compiles `page.css` with Tailwind into `site/styles.css`, copies `client.js` (as `app.js`) and `logic.js` (filtering, sorting and the hash, also used to write the rows), and writes `favicon.svg`. Icons come from `lucide-static` and are written into the HTML.
- **Run report**: GitHub step summary plus a workflow artifact. It lists:
  - slugs in `trust.json` that match no **Source**
  - unknown **Download Origins**
  - the **Unclassified** count
  - inputs that failed, with the error (addresses taken out) and the last good read; a feed by its slug only
  - versions a feed lists that were skipped, per feed and reason
  - feeds with no **Entries** for their own **Source**, by slug
  - **Entries** of feeds no longer in `feeds.json`, per slug (now **Unclassified**)
  - **Entries** published only from the archive (listed by no input today), per **Source**, counted as the versions they add to the **Source Files**
  - the number of **Developer Sources**, and the ones new this run
  - IPAs failed or unreadable, retries and weekly rechecks due or waiting
  - one line per pass, counts only: read, ok, failed, unreadable, left for later runs, waiting for a retry, held back, not read
  - IPAs never tried before this run, by host, with a warning when they are more than 3% of all IPA URLs (a host that changes its URLs, like the fastsign token, shows up here first)
  - facts records newly without a known **Entry**, back (and how many of those came from the facts archive), and archived after 30 days
  - unreachable hosts and their next check
  - hosts skipped this run, by the IPA reads or a pass, with the reason: one row per host, with what was left on it (IPAs, or a pass's keys) when it was first skipped
  - values corrected by the IPA (min iOS, size, bundle ID, version)
  - unknown libraries
  - **Entry** `category` values that map to none of the eight and are published as `other`, with how many published apps had each
  - new **Variants** and **Variant IDs**
  - apps dropped by validation
  - apps published with our icon, when there are any
  - **Shared Bundle IDs**: how many there are, how many apps they cover and how many carry two or more **Fingerprints** (an unverified app has none), then the 20 in the most **Source Files** with both counts, ties sorted by bundle ID. Report only: no published file changes
  - repo size

## Store compatibility notes (for index.html and README)

- **Feather, Ksign, BariStore**: every **Variant** shows as its own app and installs. Feather and BariStore track updates per **Variant**.
- **SideStore**: **Variants** with a derived **Variant ID** install only after turning off *Settings → Advanced → User Customizations → Bundle Identifier Check*. The real-ID **Variant** always installs.
- **AltStore**: only the real-ID **Variant** of each **App** installs. The others fail with "bundle ID does not match", and there is no setting to skip that check.
- **Variant IDs** never change once published. A **Source**'s URL never changes unless `baseURL` changes (moving to a custom domain changes every URL; existing users must re-add). `baseURL` moved from `aadityajain-dev.github.io/IPA-sources` to `ipa-sources.aadityajain.dev` on 2026-12-22, the day the Sources first went live. `identifierPrefix` stays `io.github.aadityajain-dev.ipa-sources` for good.

## The state, in the Backend

The **Backend** is a private repository, on its `main` branch ([ADR-0005](adr/0005-private-state-public-code.md)). Its `owner/name` is the repository secret `BACKEND_REPO` and is never written into code, config or docs. Its root is the state folder. It holds the files of the state-file list (see *Code and tests*):

- `ipa-facts/`: the facts store, 16 files of one line per download URL (see *Facts store files*)
- `ipa-facts-archive/`: the facts archive, records no known **Entry** points to, in the same 16 files
- `variants.json`: the **Variant** registry
- `entry-archive/`: the **Entry** archive, every **Entry** ever collected, in 16 files (not the facts archive above; its line format is under *Code and tests*). The daily build writes it and publishes from it; the seed commands carry it with the facts store, and `seed` inspects from it (see *Local seed run*)
- `hosts.json`: hosts unreachable from GitHub Actions, with the date of their next check
- `avatars/`: cached **Developer Source** avatars and `avatars.json`, their download dates
- `bridges.json`: **Source** slug → URL of a feed shared privately, edited by hand (the build does not read it yet)
- `upstreams.json`: per input, `aggregate` or `feed:<slug>`, its last good read: `{ "lastGoodRead": "YYYY-MM-DD", "count": <Entries>, "http": { "etag"?, "lastModified"? }, "identifier"? }` (`identifier`: a feed's AltStore one), sorted by input. Only the daily build reads and writes it
- one store per pass, and for some a folder of files (see *Pass stores*):
  - `tweak-files.jsonl`: one record per distinct tweak `.dylib` (see *Tweak files pass*)
  - `settings-bundles.jsonl`: the setting names of each distinct **Settings Bundle** (see *Settings bundles pass*)
  - `extension-types.json`: what each app extension is (see *Extension types*)
  - `app-icons.json` and `app-icons/`: one record per bundle ID and **Fingerprint**, and the converted icons, named `<crc32>-<size>.png` (see *App icons pass*)
- `app-store.jsonl`: what the App Store says about each real bundle ID (see *App Store lookup*)

Nothing from it goes into a public output: the run summary and artifact keep counts, URLs and names, never state records.

## State folder sync

A state folder that is a git clone is kept in step with its remote by `backend.js`. The remote and its credentials come from the caller (a checkout made by the workflow, or the user's own git login). The workflow checks the **Backend** out with `actions/checkout` and pushes it with `state-push`; the seed commands pull and push their own clone (see *Local seed run*). Apart from the maintainer's hand edits of `bridges.json`, only these two write the **Backend**.

- **Pull** clones or fetches, and makes the folder's state files the remote's. Other untracked files are left alone. A failed clone into an empty folder is removed again, so half a clone is never reused. A clone of the user's own (`BACKEND_DIR`, see *Local seed run*) is never cloned, and the pull stops rather than discard anything of theirs.
- **Push** commits only paths in the state-file list, and only when something changed. `bridges.json` is never committed. Of a retired file, only its removal is committed.
- When the remote has moved on, or a push fails, the writer fetches and rebuilds its commit on the new tip, then tries again, up to 3 times. After that it fails loudly.
- A file only one writer changed keeps that change, removals included. A file both changed is merged by its rule (see *Code and tests*).
- **A pin is never changed under a writer.** If the `variants.json` merge would change a **Variant ID** or a real-ID choice this writer's registry holds (or give two new **Variants** one ID), nothing is pushed and the command fails, so the run stops before it publishes.
- Each git call has a 30 s timeout (5 minutes for the seed commands, whose first clone brings the whole **Backend**). A token or `user:pass@` in a URL is replaced by `***` in logs and errors, and no state file's contents are ever logged.

## Workflow (`.github/workflows/publish.yml`)

- Triggers: `schedule` daily at 03:00 UTC, and `workflow_dispatch`.
- `permissions: contents: write`; a `concurrency` group so runs never overlap.
- Secrets: `BACKEND_REPO` (the **Backend**'s `owner/name`; a secret, so Actions masks it in public logs) and `BACKEND_TOKEN` (a fine-grained token for that repository only, *Contents: Read and write*). Workflows run from a fork's pull request never get them.
- Steps:
  1. stop with `BACKEND_TOKEN or BACKEND_REPO missing` when either secret is empty (an empty repository name would make `actions/checkout` check out this repository)
  2. check out `main`
  3. set up Node 22
  4. `npm ci`, then `npm run test:all` (the slow tests too)
  5. check out `publish` into a work folder (create it as an orphan branch if it does not exist)
  6. check out the **Backend** into `./backend` (gitignored), after the tests so the token is not on disk while they run; if that fails, stop with `BACKEND_TOKEN missing or expired`
  7. build into the work folder with `--state backend`
  8. upload the raw `repo.json` and the report as artifacts (14-day retention), and nothing from `backend/`
  9. push the **Backend** with `state-push --state backend`
  10. only if that succeeded: delete `_state/` from the work folder if it is still there, then commit and push to `publish` if anything changed
- **The Backend is pushed first.** Otherwise a run could publish new **Variant IDs** that the registry never saved, and the next run would choose different ones. When the **Backend** push succeeds and the `publish` push fails, the next run publishes with the saved IDs.
- The bot's name and email are set on both repositories.
- The repo is public, so Actions minutes are free. A job can run at most 6 h. The per-run IPA budget keeps daily runs to minutes.
- Cloudflare serves the site as a static-assets Worker named `ipa-sources` (Cloudflare recommends Workers over Pages for new Git-connected sites). Workers Builds deploys the `publish` branch on every push: production branch `publish`, preview builds off, no build command, deploy command `npx wrangler deploy`. `deploy/wrangler.jsonc` on `main` (`name`, `compatibility_date`, `assets.directory: ./site`, no `main` script) is copied to the root of `publish` by every build; `name` must match the Worker's name. Custom domain `ipa-sources.aadityajain.dev`. Free plan: 20,000 files, 25 MiB per file.

## Workflow (`.github/workflows/test.yml`)

- Trigger: `pull_request` to `main`, from a fork too. Never `pull_request_target`, which would run a contributor's code with rights to this repository.
- `permissions: contents: read`, no secrets, and the checkout keeps no token (`persist-credentials: false`).
- Steps: check out the pull request; set up Node from `.nvmrc`; `npm ci`; `npm run test:all`; then `npm run source:check -- --changed` against the base branch's `feeds.json` (the checkout fetches two commits for it), with the report in the step summary. No feed URL or slug goes into a shell command: the script reads them from the files.

## Workflow (`.github/workflows/token-monitor.yml`)

Watches the `<token>` in `fastsign.dev/d/<token>/<handle>/<file>` links, which changes over time. It runs separately from `publish.yml` and never touches the `publish` branch.

- Triggers: `schedule` hourly at minute 17 (`17 * * * *`), and `workflow_dispatch`. GitHub cron can run 10 to 30 minutes late, so an interval in the log is approximate. Scheduled workflows run only from the default branch, so the schedule starts only once this is merged to `main`.
- `permissions: contents: write`; its own `concurrency` group (`token-monitor`), so a long `publish` run never delays it. No `npm ci`: the command uses built-ins only.
- Steps: check out `main`; set up Node; check out the `token-log` branch into `./log` (if it does not exist yet, start an empty orphan branch); run `node src/cli.js token-check --log-dir log` and copy its line to the step summary; commit and push `token-log.jsonl` to `token-log` only if it changed.
- The `token-log` branch is an orphan branch created by the first run. Nothing deploys it. Only a token change adds a commit, so no Cloudflare deploy is triggered.
- `token-check` streams the Aggregate Repo, stops at the first `fastsign.dev/d/<token>/` link (reading at most 64 KB) and compares that token with the last one in the log. On a change it makes one `GET` with `Range: bytes=0-0` for the same file under the previous token, and records the status and whether the server answered 206. It appends one JSON line to `token-log.jsonl`:

  ```
  { seenAt, token, previousToken, previousSeenAt, intervalMinutes, oldToken: { status, honouredRange } | null }
  ```

  The first entry has `previousToken`, `previousSeenAt`, `intervalMinutes` and `oldToken` all `null`. `oldToken.status` is `null` when the old-token request failed. Nothing is appended while the token is unchanged.
- The job does not fail on a token change, or when the old-token check gets no answer. It fails only when the current token cannot be read.

## Commands

`node src/cli.js <command>` (also `npm run build`, `npm run seed`, `npm run seed:upload`):

- `build`: `--out <dir>` (default `publish`), `--state <dir>` (default `<out>/_state`), `--budget <n>` (default `ipaReads.maxPerRun`), `--aggregate <file>` (use a saved repo.json), `--save-aggregate <file>` (keep the download, for the artifact), `--report <file>` (Markdown run report), `--recheck-hosts`
  - The state folder holds the facts store, the **Variant** registry (`variants.json`), the avatars and `hosts.json`. When `--state` points elsewhere, nothing is written under `<out>/_state`.
  - `build` stops with exit code 1, before fetching anything, when the state folder has no `variants.json` but `<out>/site/index.json` exists: an empty or wrong folder would choose published **Variant IDs** again. A first build into an empty `<out>` needs no registry.
- `seed`: `--state <dir>` (default `.cache/_state`), `--aggregate <file>`, `--recheck-hosts`, `--no-download` (skip the merge of the **Backend**), `--part <i/n>` (read only one computer's part, see *Local seed run*). The downloaded repo.json and `seed-report.md` go under `.cache/`. `seed-upload` and `seed-download` always use `.cache/_state`
- `seed-upload`: `--force` uploads even when some IPAs were never attempted; `--part <i/n>` counts only that part's IPAs as never attempted
- `seed` and `seed-upload` also stop when npm kept `--part` for itself (`npm run seed --part=1/2`, without `--`), so a split seed never turns into a whole one
- `seed-upload` sends, and `seed-download` brings, the facts store, the facts archive, the **Entry** archive and the pass stores; `seed-download` also brings `bridges.json` (see *Local seed run*)
- `seed-download`: no options
- `seed` (without `--no-download`), `seed-upload` and `seed-download` need `BACKEND_REPO`, and take an optional `BACKEND_DIR` (see *Local seed run*)
- `state-push`: `--state <dir>` (required), a state folder that is a git clone; `--message <text>` (default `Update state`). Commits the changed state files and pushes them (see *State folder sync*). Prints `State pushed.` or `Nothing to push.`; exit 1 when it cannot push.
- `source:check` (`npm run source:check`, its own script): see *source:check* under *Contributing*
- `token-check`: `--log-dir <dir>` (required), the folder holding `token-log.jsonl`. Prints one line: `unchanged since <date>`, or `changed: <old> -> <new> after <n> min; old token answered <status>` (`changed: none -> <token>` on the first run; `old token answered no response` when the old-token request failed). Exit 0 for every outcome, including a failed old-token check; exit 1 when the current token cannot be read or `--log-dir` is missing.

## Config (`config.json` on `main`)

Two settings are kept out of it, in the environment or `.env`: `BACKEND_REPO`, which is secret, and `BACKEND_DIR`, which belongs to one computer (see *Local seed run*).

- `aggregateURL`, `baseURL`, `identifierPrefix`
- `minEntryRatio`
- `stripDescriptionPatterns`
- `ipaReads`: `maxPerRun`, `concurrency` per host plus a default, `delayMs`, `timeoutMs`, `maxTries` (3), `recheckAfterDays` (7), `pruneAfterDays` (30)
- `appStore`: `delayMs` (3500), `retryAfterSeconds` (30), `idsPerRequest` (100), `recheckAfterDays` (30), `minRechecksPerRun` (200)
- `hostBackoff`: `maxWaitMinutes`, `giveUpAfterMinutes`, `unreachableAfterTries` (3), `recheckAfterDays` (7)
- `offline`
- `excludedOrigins`
- `ignoredLibraries`, `makers`
- `passes`: an object of `<name>: { "maxPerRun": n }`, the most keys a pass reads in one `build`, a whole number of 0 or more. Built in: `tweakFiles` 300, `settingsBundles` 300, `extensionTypes` 500, `appIcons` 200; what `config.json` gives wins

## Code and tests

- Node ≥ 22, ES modules. The pipeline uses built-ins only (`fetch`, `zlib`, `node:test`). The index page adds development dependencies: `tailwindcss` and `@tailwindcss/cli` (the stylesheet) and `lucide-static` (icons), installed with `npm ci` from `package-lock.json`.
- Modules (`src/`), each testable without the network:
  - *Collect* and the merge by **Facts key** (`collect.js`) and the **Aggregate Repo** **Collector**: fetch and sanity check (`aggregate.js`)
  - **Source** classification
  - `feeds.json` and the slug rules (`feeds.js`; see *Feeds*)
  - zip reader (central directory and single files)
  - plist reader (XML and binary)
  - the host rules and the polite fetcher (`polite-fetch.js`)
  - the **Feed Collector** (`feed-collector.js`; see *Pipeline*)
  - Mach-O reader (`macho.js`, used for the main program): from the start of a program or tweak dylib, the libraries it loads (without system and Swift ones), its install name, whether it is encrypted and its minimum iOS. A fat file is read from its arm64 slice. A file it cannot read within its byte cap gives a reason, never an error
  - app icon converter (`cgbi.js`): turns Apple's altered CgBI PNG into a standard PNG and returns a standard PNG as is. Anything else gives `null`: a broken file, one over 1024×1024 or 4 MB (read or written), or an interlaced or non-RGB(A) 8-bit CgBI. Each row keeps its PNG filter type, so the result is about as small as the input. Used by the app icons pass
  - app icons (`icon-pass.js`): the pass, and the copies a build publishes
  - the tint colour of a PNG (`tint.js`), used by the app icons pass
  - extension point labels (`extension-points.js`: what each app extension is, from its extension point identifier)
  - what the **Facts Summary** takes from the tweak files pass's store (`summary-facts.js`: main tweaks and versions)
  - App Store facts from `iTunesMetadata.plist` (`itunes-metadata.js`, not read by the inspector yet). The file also holds the downloader's Apple ID, name and purchase details, so it is read through an allowlist: `itemId`, `softwareVersionBundleId`, `itemName`, `artistName`, `artistId`, `genre`, `genreId`, `subgenres` (`{ genreId, genre }`, in the plist's order, at most 16) and `releaseDate`. Every key is present, `null` when missing or of the wrong type (a string of digits counts as a number; a string over 256 characters is `null`). Apple's genre names are kept as they are. A file that is broken, not a dictionary or over 128 KiB gives `null`, and no error is raised
  - strings file reader (`strings-file.js`, used by the settings bundles pass): a `.strings` file as keys and text, in the file's order. It reads old-style `"key" = "value";` in UTF-8 or UTF-16 (with or without a BOM), with comments and escapes, and XML or binary plists through the plist reader. A file over 1 MiB or a broken plist gives nothing; a key over 256 characters or a value over 1,000 is left out; at most 5,000 entries are kept. In an old-style file, a string or comment that never closes ends the reading
  - **Settings Bundle** feature names (`settings-bundle.js`, used by the settings bundles pass):
    - with a `Root.plist` (`settingsLabels`): the `label` of each item, translated through the English strings when the label is a key there; a label with no translation is shown as written. Group titles (`PSGroupCell`) are left out
    - without one (`featureLabelsFromStrings`): the English values of at most 6 words that do not end in `.`, `?`, `!` or `…`, hold no format placeholder (`%@`, `%d`) or link, are on one line and are not a common interface word (`OK`, `Cancel`, `Settings`, `Error`…, listed in the module)
    - in both, each name is one line without control characters or a closing colon, at most 80 characters. Blanks, bare keys (one word with an underscore, such as `HIDE_SHORTS`) and repeats (ignoring case) are left out, and at most 300 names are kept, in the file's order
  - feed parser (`feed-parser.js`): `parseFeed(text)` turns one AltStore-format feed into `{ entries, meta, skipped }`, with no network:
    - `entries`: one **Entry** per version, in feed order and in the **Aggregate Repo**'s shape (app fields, one item in `versions[]`, the same values in the flat fields). An app without a `versions` list is read from its flat `version`, `versionDate`, `versionDescription`, `downloadURL`, `size` and `minOSVersion`. That is the only difference between the two shapes, and no format (ESign, Feather) has code of its own. SideStore's `releaseChannels` are not read
    - `meta`: the feed's `name`, `identifier`, `iconURL` and `website`, each `null` when missing
    - `skipped`: `[{ reason, count }]`, for versions without an HTTPS `downloadURL`, apps or versions that are not objects, and versions over the limit. A reason never quotes the feed
    - in the path of a GitHub release download link, `%40` is turned into `@`, as the **Aggregate Repo** writes it, so the feed's copy of a file has the same **Facts key** (the AppTesters feed writes `%40`). Every other link is kept as written
    - a document that is not a feed (not JSON, no `apps` list, over 40 MB) throws `FeedError`, whose message never quotes it, so a private feed's URL cannot reach a log
    - a feed is untrusted data: only the AltStore fields used to build a **Source File** are copied, each with its type checked (`appPermissions`, `marketplaceID` and ESign's own fields are not), links must be http(s), at most 50,000 **Entries** and 50 screenshots a list are kept, names and subtitles are cut at 512 characters and descriptions at 20,000, and an over-long bundle ID, version, date or URL is left out
  - **Entry** archive (`entry-archive.js`): keeps every **Entry** ever collected, so a build can stay published after its **Entry** disappears upstream (see *Pipeline*). It is not the facts archive, which keeps IPA facts records.
    - It is the folder `entry-archive/` in the state folder: one JSON line per **Facts key**, in 16 files named as the facts store's are (see *Facts store files*). One file would be about 24 MB for the 16,149 download URLs of 2026-12-22 and grow with every new build, past GitHub's 50 MiB warning in about two years.
    - A line is `{ key, entry, firstSeen, lastSeen, from, sourceSlug? }`: the raw **Entry** as collected, with the newest real download URL; the days it was first and last listed; each input that listed it on `lastSeen` (`aggregate`, `feed:<slug>`) with its position in that input's list; and `sourceSlug`, set only when the line is made. An **Entry** without a download URL has no **Facts key** and is not kept.
    - `add` appends the line at once, so a crash loses at most one line, and an unparseable last line is ignored. `compact` keeps one line per key, sorted by key, and rewrites only the files that changed. Nothing is ever removed.
    - `recordListing`, which the build uses, takes a whole input's list at once, keeps the first **Entry** of each key, writes each file once (compacted) and returns the **Entries** the list does not hold, in **Facts key** order.
    - `mergeArchives` is the union of two copies. Per key the newer `lastSeen` wins with its `entry` and `from`; on the same day `from` holds the inputs of both and the second copy's `entry` wins. `firstSeen` is the earlier one, and `sourceSlug` is the earlier line's, none if it has none (first seen on the same day, the first copy's, else the second's).
  - **Fingerprint**
  - **Variant** grouping and **Variant ID** registry
  - **Source File** builder and validation
  - **Source** icons and **Developer Source** avatars (cache, refresh, rejected files)
  - **Trust Levels**
  - **Facts Summary**
  - index and report writers
  - the index page (its HTML, and filtering, sorting and the URL hash)
  - IPA inspector with backoff (network behind an injectable fetch); its queue loop (`runByHost`) also runs the passes
  - the pass runner (`passes.js`) and the pass stores (`pass-store.js`), tested with a fake pass
  - the App Store lookup (`app-store.js`, see *App Store lookup*), tested with a fake lookup API
  - the Tweak files pass (`tweak-files.js`; see *Tweak files pass*)
  - the settings bundles pass (`settings-pass.js`)
  - the extension types pass (`extension-pass.js`, see *Extension types*), tested with the real runner over small IPAs
  - token monitor: `token-probe.js` (reads the token, probes the old one, builds the log entry; fetch injected) and `token-log.js` (the log file and one check run)
  - the state-file list and merge rules (`state-files.js`) and the git sync of a state folder (`backend.js`), tested against local bare repositories
  - the seed commands' merge into and out of the **Backend** (`seed-upload.js`), tested the same way
  - a split seed's parts (`seed-part.js`), tested with two computers against one local bare repository
- **The state-file list** (`STATE_FILES` in `state-files.js`) names every state file with its merge rule and whether the seed commands move it. A new store is added there; a test fails when a rule has no implementation or a pass's store is not listed. A pass's rows come from `passStoreRows(store, { folder })`: the store, merged by `newer`, and with `folder` also the folder named after it, merged by `follows`.

  | Path | Merge rule | Seed commands |
  |---|---|---|
  | `ipa-facts/` | `facts`, file by file: by record, `pickRecord` for one both writers changed | download and upload |
  | `ipa-facts.jsonl` | `retired`: the old single file. A push commits its removal after the records moved into the folder; if another writer changed it meanwhile it stays, and is reported as left over | neither |
  | `ipa-facts-archive/` | `facts`, as `ipa-facts/` | download and upload |
  | `variants.json` | `registry`: union by key; the pin already on the remote wins | neither |
  | `entry-archive/` | `entries`, file by file: `mergeArchives`. On the same `lastSeen` the pushing writer's `entry` wins; `sourceSlug` is that of the line first seen earlier, or on the same day the remote's (in a seed merge the **Backend**'s `entry` wins) | download and upload |
  | `hosts.json` | `ours`: the pushing writer's copy | neither |
  | `avatars/` | `ours`, file by file | neither |
  | `bridges.json` | `theirs`: edited by hand on the remote, never committed by a push | download only |
  | `upstreams.json` | `upstreams`: per input, the newer `lastGoodRead`; on the same day the pushing writer's | neither |
  | a pass's store | `newer`: union by key; for one both writers changed, an `ok` record wins over a failure, otherwise the newer `checkedAt` | download and upload |
  | `app-store.jsonl` | `newer`, as a pass's store: a found app (`ok`) wins over a `missing` record | download and upload |
  | a pass's folder | `follows`, file by file: with two differing copies, the one whose record in the index (naming it in `file`) `newer` would keep | download and upload |

- Tests run against a small hand-made `repo.json` fixture plus tiny zip, plist and Mach-O fixtures. Together they cover:
  - several **Sources** and an unknown origin
  - a **Variant** with a hidden "No Plugins" build
  - an **App** with several **Variants**
  - a repeated version
  - an invalid app
  - an unverified **Entry**
  - hand-trimmed feeds in `test/fixtures/feeds/`: a `versions[]` feed, a flat one, an ESign file and a Feather file, and hostile or odd feeds built in the test
  - ZIP64
  - single files from a zip: stored, deflated, a cut stream, the size caps and hostile offsets and sizes
  - the main program: stored, deflated, fat within and beyond the cap, missing, not Mach-O
  - a binary plist
  - hostile plists: shared references, loops, deep nesting, impossible counts and unclosed XML, each refused at once
  - `.strings` files in every encoding, and the feature names taken from a `Root.plist` or from the strings alone
  - the Facts Summary over version 2 facts: helpers, tweak versions, the Bundle ID and App ID lines, a build the passes have not read, and one whole build over a small IPA
  - the settings bundles pass: which builds and bundles count (the SDK bundle included), the keys, child panes and their caps, and a changed or broken file
  - resume after a partial facts store
  - the facts store's 16 files, and the move from the old single file
  - archiving records no known **Entry** points to, and taking them back
  - the **Entry** archive: one line per **Facts key**, damaged lines, and merging two copies
  - a build publishing, reading and pruning from the **Entry** archive, with a snapshot of the fixture build's **Source Files** (`test/fixtures/published.snapshot.json`, without the **Facts Summary**)
  - host backoff and the offline stop
  - the passes: which keys and from which IPA, budgets, retries, resume, a `.json` journal, and merging two copies of a store and its folder
  - the polite fetcher: redirects, size and HTTPS limits, a pause shared with IPA inspection, and a `label` keeping the URL out of logs and errors
- **Fast and slow tests.** `test/*.test.js` are the fast tests (`npm test`, about 10 seconds). `test/slow/` holds the tests that create git repositories or run whole builds (`npm run test:slow`, about 3 minutes); `npm run test:all` runs both. Both workflows run `test:all`. `test/reporter.js` prints only failures and one line of totals.
- `publish.yml` runs `npm run test:all` before building, and nothing is published if tests fail. The token monitor runs no tests, deliberately.
- The workflows are tested from their YAML: for `publish.yml`, the order of the secret check, the **Backend** checkout and the two pushes, and what the run artifact holds; for `test.yml`, its trigger, permissions and commands, and that it names no secret. The issue forms are tested the same way, from their text.
- `scripts/sample-ipa-contents.js` is a one-off measurement for [.scratch/ipa-reread](../.scratch/ipa-reread/spec.md) 02, not part of the pipeline: it reads about 50 IPAs from a copy of the facts store and writes `.cache/sample-report.md`. It asks a host for one thing at a time, `ipaReads.delayMs` apart, stops asking a host that answers 403, 429 or 503, and never requests `iTunesMetadata.plist`.

## Comments

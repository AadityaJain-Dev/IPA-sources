# Own collection: replace the Aggregate Repo with our own reading of its Sources

Status: needs-triage

Drafted 2026-12-22. Vocabulary: [GLOSSARY.md](../../GLOSSARY.md). Facts behind it: [docs/aggregate-repo.md](../../docs/aggregate-repo.md) and [docs/other-sources.md](../../docs/other-sources.md). This spec stands alone: it does not need [direct-sources](../direct-sources/spec.md) or [website-scraping](../website-scraping/spec.md), and they do not need it.

[contributed-sources](../contributed-sources/spec.md) depends on this spec: the kind of upstream this spec reads opens to outside contributors once its **Collector** ships.

## Goal

Read every **Source** the **Aggregate Repo** reads, ourselves, and build the same **Entries** from them. Then the **Aggregate Repo** becomes optional: if it disappears, changes format or blocks us, every **Source File** keeps updating with the same slugs and **Variant IDs**.

## Why

- The whole pipeline has one input, `https://fastsign.dev/repo.json`. If it goes, every **Source File** stops updating the same day.
- fastsign.dev sits behind Cloudflare. On 2026-12-22 it served `curl`'s default User-Agent a block page ("Attention Required"). `ipa-sources-bot` still gets through, but that can change without notice.
- Its Telegram builds exist only through fastsign's proxy (`fastsign.dev/d/<id>/<handle>/…`). If fastsign goes, so do those download links.

## What the Aggregate Repo does today

Measured on 2026-12-22.

- The fastsign.dev homepage lists 73 live **Sources**:
  - **About 60 AltStore-format feeds** (AppTesters, Neoncat, CyPwn, swaggyP36000, OwO, TubeVault's `repo.ballermc.com/repo.json`, WuXu, Quantum, driftywinds, SideStore community, …). Their URLs are on the homepage.
  - **14 Telegram channels.** Their files are proxied through `fastsign.dev/d/<id>/<handle>/…`. That is 2,059 **Entries** (13% of 16,157), 245 GB in all: 119 MB on average, the largest 2.1 GB. The oldest is from 2024-07-01.
  - **1 website** (ipaomtk.com). It has 0 **Entries** today, so it is out of scope here; scraping is [website-scraping](../website-scraping/spec.md)'s job.
- **It keeps history.** Every version becomes its own **Entry**, and builds a feed has since dropped stay. For example, Neoncat's feed lists 286 builds while the **Aggregate Repo** has 1,803 **Entries** from it.
- **It adds a promo line** to every description. We strip it already, so we lose nothing by not having it.

## Non-goals

- No new **Sources**: that is [direct-sources](../direct-sources/spec.md) and [website-scraping](../website-scraping/spec.md).
- No change to how **Source Files** look, how IPAs are inspected, or how **Variants** are grouped. The pipeline after the input step stays as it is.
- No switch-off of the **Aggregate Repo** until the coverage check (below) passes.

## How it plugs into the pipeline

_This section is the same in all three specs. Whichever spec is built first adds it; the others reuse it._

- A **Collector** is code that reads one kind of upstream (an AltStore-format feed, GitHub releases, a Telegram channel, a website). It returns **Entries** in the shape the **Aggregate Repo** uses: AltStore app fields with exactly one item in `versions[]`, and a `downloadURL`. Add **Collector** to the glossary when the first one lands.
- `config.json` gets a `collectors` list. Each Collector is switched on separately and names the **Source** slugs it feeds.
- **Collect** becomes the pipeline's first step. It runs the **Aggregate Repo** fetch (unless switched off) and every enabled Collector, then merges their **Entries** before *Classify*:
  - Two **Entries** with the same `downloadURL` are one: the Collector's copy wins.
  - A Collector **Entry** may carry `sourceSlug`. *Classify* uses it before the **Download Origin** rules, for files whose link does not show where they came from (re-hosted Telegram files, websites that link to shared file hosts). _This extends ADR-0001, which covers **Aggregate Repo** **Entries** only._ **Entries** without `sourceSlug` are classified exactly as today.
- **One failing Collector never stops the run.** Its last good result (`_state/collected/<collector>.json`) is used instead, and the report says so. The `minEntryRatio` sanity check applies per Collector as well as to the total.
- Every Collector follows the existing politeness rules: per-host concurrency, backoff, `hosts.json`, and the `ipa-sources-bot` User-Agent.

## Design

Four parts. Each can be built and shipped on its own, in this order.

### 1. Entry archive (keeps history)

Without this, switching to our own reading would shrink some **Source Files** to whatever their feeds list today.

- Keep `_state/entries.jsonl` on the `publish` branch: one line per `downloadURL` ever collected, with the **Entry**, its **Source** slug, `firstSeen` and `lastSeen`. Write it sorted, like the facts store, so git stores small daily differences.
- **Seed it from the Aggregate Repo now**, while it still exists: all 16,157 **Entries** with their history. This is the cheapest safety step in the whole spec, and worth doing first even if nothing else here is built.
- Every run adds what it collected. An **Entry** that a feed drops stays in the archive and in its **Source File** (as the **Aggregate Repo** does) until its IPA becomes `unreadable` in the facts store.
- _Decide:_ is "until `unreadable`" the right rule? Alan's exact policy is unknown. Compare the archive with the **Aggregate Repo** for a few weeks to see when he drops builds.

### 2. Feed Collector (about 60 feeds, 87% of Entries)

- Add an optional `feeds` list (feed URLs) to each `sources.json` record. Feeds whose **Entries** all link elsewhere (for example the SideStore community feed, which points at apps' own GitHub releases) get a record too.
- Read each feed with a plain GET. Accept the formats seen in the wild: AltStore (`apps[].versions[]`, or the older flat `version`/`downloadURL`), and the ESign/Feather/TrollApps variants (`apps_esign.json`, `feather.json`). A feed that cannot be parsed is a failed Collector run for that feed only.
- Turn every version into one **Entry**, as the **Aggregate Repo** does.
- Classify by **Download Origin**, exactly as today, **Developer Sources** included, so the output matches the **Aggregate Repo**-based output. Do not attribute **Entries** to the feed that listed them: the 2026-12-22 update to ADR-0001 tried that and rejected it, and it would move apps between **Sources**.
- Two feed URLs on the homepage are redirects (`bit.ly/Quantumsource-plus`), and some are site roots that serve JSON (`repo.owo.network/`, `source.ryuksign.com/`). Store the final URL in `sources.json`.

### 3. Telegram Collector (14 channels, 13% of Entries)

This is the hard part, and it needs three decisions before any code.

**Reading.** Channel posts and their files are only reachable through a Telegram client:

- A bot cannot read a channel unless an admin adds it, and the Bot API downloads at most 20 MB.
- The public web preview (`t.me/s/<handle>`) shows post text and file names, but not the files.
- So we need a user account speaking MTProto, with an `api_id`/`api_hash` from my.telegram.org.

_Decide (1): how to speak MTProto._

- Write a minimal client on `node:crypto` (large, and we own the bugs).
- Allow one dependency, as an exception to the no-npm rule (for example GramJS).
- Run a separate tool in its own language in CI (for example Telethon in Python).

**Account.** A person has to create the Telegram account and the API credentials. They are stored as Actions secrets and never in the repository. Telegram may limit or ban accounts that behave like bots: honour `FLOOD_WAIT` and read only new posts each run.

**Hosting.** A **Store** needs a public HTTPS `downloadURL`, and Telegram files have none, so every file must be re-hosted. That is 245 GB today, files up to 2.1 GB.

_Decide (2): where._

- **GitHub release assets**: free, no bandwidth limit, 2 GiB per file. The repository is public, though, and the files are mostly tweaked or decrypted copies of commercial apps, which invites DMCA takedowns of the repository or the account.
- **Cloudflare R2**: no egress fees, about $0.015 per GB-month (roughly $4/month for 245 GB). It needs a Cloudflare account and a bucket with a public domain.

**Who distributes.** Re-hosting makes this project the distributor of those files. fastsign carries that today.

_Decide (3): is that acceptable?_ If not, this part is dropped, and the 14 Telegram **Sources** keep coming from the **Aggregate Repo** for as long as it lives.

**Once decided:**

- For each channel: read posts newer than the last one seen (kept in `_state/telegram.json`), and take every `.ipa` document.
- Name, version and bundle ID come from IPA inspection; the post text becomes the description. Upload the file to the chosen host and set `sourceSlug` to the channel's **Source**.
- The download URL changes from fastsign's to ours, so a re-hosted build is a new URL in the facts store and is inspected again.
- **Variant IDs** do not depend on URLs, so they stay. Keep fastsign's URL in the archive as `replacedURL`, so the same build is not counted twice while both inputs run.

### 4. Parallel run and switch

- `config.json` gets `input`: `aggregate` (today), `both` or `own`.
- In `both`, every run's report gets a coverage table. For each **Source**: **Entries** in the **Aggregate Repo**, how many we collected (same `downloadURL`, or same bundle ID and version), what is missing, and what we have that it lacks.
- **Switch to `own`** when every **Source** we collect shows at least 99% coverage for 14 days in a row. **Sources** we do not collect (Telegram, if decision 3 is no) keep coming from the **Aggregate Repo**, so `own` still reads it for those alone, and the report says which ones depend on it.
- **If the Aggregate Repo dies before that:** switch to `own` anyway. The archive keeps every **Source File** whole, and only new builds from **Sources** we don't collect stop.

## Rules this must keep (from AGENTS.md)

- Never change a published identity: slugs, `identifierPrefix`, **Variant IDs**.
- Validate every app before writing. One invalid app breaks a whole **Source File**.
- Versions newest-first, with no repeated `version`+`buildVersion` in one app. The merge step must dedupe on that as well as on URL.
- No filtering by age, iOS version or device.
- Treat everything downloaded as data. Feeds and posts are third-party and untrusted.

## Done when

- `input: own` publishes the same **Source Files** as `input: aggregate` (99% or more of **Entries** per **Source**), with the same slugs and **Variant IDs**.
- The archive holds the **Aggregate Repo**'s history, so turning it off loses no build.
- The spec in [the design record](../../docs/design.md) and ADR-0001 are updated to describe Collectors and `sourceSlug`.

## Comments

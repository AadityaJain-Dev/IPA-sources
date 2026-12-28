# Telegram Bridge: a separate project that mirrors Telegram channels as a feed

Status: needs-triage

On hold (maintainer, 2026-12-28): the four decisions wait.

Written 2026-12-22 (from own-collection part 3). Kept in IPA-sources so it can be copied to its own repository or handed to someone; **nothing here is built in IPA-sources**, whose rules forbid hosting IPAs and running a Telegram client. Since triage on 2026-12-27 it is a project of its own (roadmap decision 6). See IPA-sources' [roadmap](../roadmap.md) for how it fits.

## Terms (so this spec stands alone)

- **IPA-sources**: the project that splits Alan's Gigantic Repo (`https://fastsign.dev/repo.json`, the *Aggregate Repo*) into one catalog per upstream *Source*, and checks every IPA with partial downloads. It reads AltStore-format feeds only.
- **Source**: who published a build: here, one Telegram channel.
- **Entry**: one version of one app, in the AltStore feed shape: app fields with exactly one item in `versions[]` and a `downloadURL`.
- **Wanted List**: a file in IPA-sources listing what has no feed yet. `wanted/telegram.json` is a sorted JSON array of channel handles (no `@`, no link), open to anyone's pull request.
- **Bridge**: an AltStore-format feed, published outside IPA-sources, for something on one of its **Wanted Lists**. Once added to IPA-sources it is an ordinary feed: no special label and no separate approval.
- **AltStore-format feed**: JSON with `name`, `identifier`, and `apps[]`, each app with `bundleIdentifier`, `name`, `developerName`, `iconURL`, `localizedDescription` and `versions[]` (`version`, `buildVersion`, `date`, `downloadURL`, `size`, `minOSVersion`, `localizedDescription`).

## Goal

Publish one AltStore-format feed per Telegram channel on IPA-sources' `wanted/telegram.json`, whose download links are files this project hosts. One feed per channel means each channel gets its own slug in IPA-sources' `feeds.json`. IPA-sources can then list the channel as a **Source** even without the Aggregate Repo, and channels nobody carries become readable.

## What is known (measured 2026-12-22)

- The Aggregate Repo reads 14 Telegram channels and proxies their files through `fastsign.dev/d/<id>/<handle>/…`: 2,059 **Entries** (13% of 16,157), 245 GB in all, 119 MB on average, the largest 2.1 GB, the oldest from 2024-07-01.
- Two more channels are wanted and carried by nobody: iOSAppsFree and MelonsIPAs.
- A bot cannot read a channel unless an admin adds it, and the Bot API downloads at most 20 MB. The public preview (`t.me/s/<handle>`) shows posts and file names, not files. So reading needs a user account speaking MTProto, with an `api_id`/`api_hash` from my.telegram.org.
- Telegram may limit or ban accounts that behave like bots: honour `FLOOD_WAIT` and read only new posts.

## Open decisions (why this is needs-info)

The maintainer will research these four, and how fastsign (the Aggregate Repo) reads and serves its 14 channels, before answering.

1. **How to speak MTProto**: a minimal hand-written client on `node:crypto` (large, and its bugs are ours); one dependency such as GramJS; or a separate tool in another language (Telethon in Python).
2. **Where to host the files**: a **Store** needs a public HTTPS `downloadURL`, and Telegram files have none. GitHub release assets are free with no bandwidth limit and 2 GiB per file, but the files are mostly tweaked or decrypted copies of commercial apps, which invites DMCA takedowns of the repository or the account. Cloudflare R2 has no egress fees and costs about $0.015 per GB-month (about $4 a month for 245 GB). A third-party mirror service is a third option.
3. **Who distributes**: hosting makes the operator the distributor of these files. Decide who that is, under which account, and that it is never IPA-sources' account or repository.
4. **Or someone else's**: an existing service that already mirrors these channels into a feed may make this project unnecessary. Look first.

## Design (once decided)

- Read the channel list from IPA-sources' `wanted/telegram.json` on `main` each run.
- Keep the last post id read per channel; each run reads newer posts and takes every `.ipa` document.
- Upload each file to the chosen host; its URL never changes afterwards.
- Build the **Entry** from the IPA itself (bundle ID, version, build, minimum iOS from `Info.plist`; size from the file) and the post (text as description, post date as version date, channel name as `developerName`).
- Publish each channel's feed over HTTPS, newest version first in each app, never repeating `version`+`buildVersion` in one app (Stores never sort and break on bad data).
- Respect the channel: credit it in each description, and drop a channel whose owner asks.

## Offering it to IPA-sources

Submit each feed URL like any feed: a pull request adding one line to IPA-sources' `feeds.json`, or privately to its maintainer, who keeps it in the **Backend**'s `bridges.json` under the same slug. A channel the Aggregate Repo already carries keeps its existing slug (IPA-sources' slug rules).

## Steps

| # | Step | Blocked by | Status |
| --- | --- | --- | --- |
| 01 | [Make the four decisions](issues/01-decide.md) | nothing | needs-info |
| 02 | [Read new posts and their IPA files](issues/02-read-channels.md) | 01, IPA-sources contributing/07 | ready-for-human |
| 03 | [Host the files](issues/03-host-files.md) | 02 | ready-for-human |
| 04 | [Publish the feed](issues/04-publish-feed.md) | 03 | ready-for-human |
| 05 | [Offer the feeds to IPA-sources](issues/05-register-in-ipa-sources.md) | 04 | ready-for-human |

## Comments

> *This was generated by AI during triage.*

- A separate project (roadmap 6). Steps 02–05 are `ready-for-human` until the maintainer moves this spec; 01 stays `needs-info` while the maintainer researches the four decisions and how fastsign does it.
- The channel list now comes from IPA-sources' `wanted/telegram.json` (roadmap 5).
- Step 05 is now an ordinary feed submission: one line in `feeds.json`, or privately into the **Backend**'s `bridges.json` (roadmap 2). No `upstreams/<id>.json`, no approval, no "File mirrored by" label (roadmap 6).
- One feed per channel, so each channel maps to one slug in `feeds.json`.

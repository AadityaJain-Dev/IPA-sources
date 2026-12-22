# Telegram Bridge: a separate project that mirrors Telegram channels as a feed

Status: needs-info

Written 2026-12-22 (from own-collection part 3). Kept in IPA-sources so it can be copied to its own repository or handed to someone; **nothing here is built in IPA-sources**, whose rules forbid hosting IPAs and running a Telegram client. See IPA-sources' [roadmap](../roadmap.md) for how it fits.

## Terms (so this spec stands alone)

- **IPA-sources**: the project that splits Alan's Gigantic Repo (`https://fastsign.dev/repo.json`, the *Aggregate Repo*) into one catalog per upstream *Source*, and checks every IPA with partial downloads. It reads JSON only.
- **Source**: who published a build: here, one Telegram channel.
- **Entry**: one version of one app, in the AltStore feed shape: app fields with exactly one item in `versions[]` and a `downloadURL`.
- **Bridge**: an AltStore-format feed published outside IPA-sources that mirrors something IPA-sources cannot read itself. IPA-sources reads it only after its maintainer approves it, and labels its builds "File mirrored by <host>".
- **AltStore-format feed**: JSON with `name`, `identifier`, and `apps[]`, each app with `bundleIdentifier`, `name`, `developerName`, `iconURL`, `localizedDescription` and `versions[]` (`version`, `buildVersion`, `date`, `downloadURL`, `size`, `minOSVersion`, `localizedDescription`).

## Goal

Publish one AltStore-format feed per Telegram channel (or one feed with a channel field per app), whose download links are files this project hosts. IPA-sources then lists the channel as a **Source** again even without the Aggregate Repo, and new channels contributors ask for become readable.

## What is known (measured 2026-12-22)

- The Aggregate Repo reads 14 Telegram channels and proxies their files through `fastsign.dev/d/<id>/<handle>/…`: 2,059 **Entries** (13% of 16,157), 245 GB in all, 119 MB on average, the largest 2.1 GB, the oldest from 2024-07-01.
- Two more channels are wanted and carried by nobody: iOSAppsFree and MelonsIPAs.
- A bot cannot read a channel unless an admin adds it, and the Bot API downloads at most 20 MB. The public preview (`t.me/s/<handle>`) shows posts and file names, not files. So reading needs a user account speaking MTProto, with an `api_id`/`api_hash` from my.telegram.org.
- Telegram may limit or ban accounts that behave like bots: honour `FLOOD_WAIT` and read only new posts.

## Open decisions (why this is needs-info)

1. **How to speak MTProto**: a minimal hand-written client on `node:crypto` (large, and its bugs are ours); one dependency such as GramJS; or a separate tool in another language (Telethon in Python).
2. **Where to host the files**: a **Store** needs a public HTTPS `downloadURL`, and Telegram files have none. GitHub release assets are free with no bandwidth limit and 2 GiB per file, but the files are mostly tweaked or decrypted copies of commercial apps, which invites DMCA takedowns of the repository or the account. Cloudflare R2 has no egress fees and costs about $0.015 per GB-month (about $4 a month for 245 GB). A third-party mirror service is a third option.
3. **Who distributes**: hosting makes the operator the distributor of these files. Decide who that is, under which account, and that it is never IPA-sources' account or repository.
4. **Or someone else's**: an existing service that already mirrors these channels into a feed may make this project unnecessary. Look first.

## Design (once decided)

- Keep the last post id read per channel; each run reads newer posts and takes every `.ipa` document.
- Upload each file to the chosen host; its URL never changes afterwards.
- Build the **Entry** from the IPA itself (bundle ID, version, build, minimum iOS from `Info.plist`; size from the file) and the post (text as description, post date as version date, channel name as `developerName`).
- Publish the feed over HTTPS, newest version first in each app, never repeating `version`+`buildVersion` in one app (Stores never sort and break on bad data).
- Respect the channel: credit it in each description, and drop a channel whose owner asks.

## Steps

| # | Step | Blocked by | Status |
| --- | --- | --- | --- |
| 01 | [Make the four decisions](issues/01-decide.md) | nothing | needs-info |
| 02 | [Read new posts and their IPA files](issues/02-read-channels.md) | 01 | needs-triage |
| 03 | [Host the files](issues/03-host-files.md) | 02 | needs-triage |
| 04 | [Publish the feed](issues/04-publish-feed.md) | 03 | needs-triage |
| 05 | [Offer the feed to IPA-sources as a Bridge](issues/05-register-in-ipa-sources.md) | 04 | needs-triage |

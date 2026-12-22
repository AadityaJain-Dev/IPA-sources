# 06: Open Telegram channels to contributors

Status: needs-triage

Spec: [../spec.md](../spec.md), decision 14. Needs ticket 03 and the Telegram **Collector** ([own-collection](../../own-collection/spec.md) part 3), which first needs its three decisions: how to speak MTProto, where to re-host files, and whether this project accepts being their distributor.

## What to build

- A contributor can add a Telegram channel by its handle in a **Source** file.
- `source:check` for Telegram: the channel is public, and its recent posts hold `.ipa` documents. It reads through the Telegram **Collector**'s client only; the PR workflow has no Telegram credentials, so in the workflow this part of the check is skipped and the maintainer runs it locally.
- **Entries** carry `sourceSlug`, because a re-hosted file's link does not show its channel.
- Mark Telegram channels as open in both guides.

## Acceptance

- Until the Telegram **Collector** ships, the guides say Telegram requests are accepted and waiting.

## Comments

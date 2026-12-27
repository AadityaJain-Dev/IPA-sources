# 02: Read new posts and their IPA files

Status: ready-for-human
Blocked by: 01, IPA-sources contributing/07

Spec: [../spec.md](../spec.md)

- Read the channel list from IPA-sources' `wanted/telegram.json` on `main`.
- Log in with the chosen approach, read posts after the last seen id, download `.ipa` documents, honour `FLOOD_WAIT`.

**Acceptance**

- One channel's new posts are read twice without downloading anything twice.

## Comments

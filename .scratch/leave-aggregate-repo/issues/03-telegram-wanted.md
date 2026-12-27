# 03: Put the 14 Telegram channels on the Wanted List

Status: ready-for-agent
Blocked by: contributing/07

Spec: [../spec.md](../spec.md), *Telegram channels*

- Add the handles of the 14 Telegram channels the **Aggregate Repo** proxies to `wanted/telegram.json`, in the format contributing/07 defines: handle only, never a link. They are the `sources.json` **Sources** of kind `telegram`.
- `docs/design.md` *Sources*: one line saying these channels depend on fastsign's proxy and are on the **Wanted List**.

**Acceptance**

- contributing/07's format test passes on `wanted/telegram.json`.
- A test checks that every `telegram` match in `sources.json` has its handle in `wanted/telegram.json`, and finds 14.

## Comments

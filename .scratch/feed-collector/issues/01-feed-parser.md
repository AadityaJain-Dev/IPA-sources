# 01: Parse both feed shapes into Entries

Status: ready-for-agent
Blocked by: nothing

Spec: [../spec.md](../spec.md), *Reading a feed*

Test-first. A pure module, `src/feed-parser.js`, with fixtures in `test/fixtures/feeds/`: small, hand-trimmed copies of an AltStore `apps[].versions[]` feed, a flat AltStore feed, an ESign file and a Feather file.

- `parseFeed(text)` returns `{ entries, meta, skipped }`, or throws a `FeedError` for a document that is not a feed.
  - `entries`: one **Entry** per version, in the **Aggregate Repo**'s shape (app fields, one item in `versions[]`, `downloadURL`), in feed order.
  - `meta`: `name`, `identifier`, `iconURL`, `website`.
- One code path for both shapes. ESign and Feather files go through it with no branch of their own: they either fit the AltStore fields or fail.
- Skip and count versions without an HTTPS `downloadURL`. Never throw on odd fields, only on a document that is not a feed.
- `docs/design.md` *Code and tests*: list the module and its fixtures.

**Acceptance**

- The `versions[]` and flat fixtures give the expected **Entries** and `meta`.
- The ESign and Feather fixtures each give **Entries** or a `FeedError`, with no format-specific code. The test records which.
- A version with an `http://` link is skipped and counted.
- `null`, an HTML page and `{ "apps": "x" }` each throw `FeedError`.

## Comments

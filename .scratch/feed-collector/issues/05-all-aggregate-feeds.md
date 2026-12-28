# 05: Add the rest of the Aggregate Repo's feeds

Status: ready-for-agent
Blocked by: 03

Spec: [../spec.md](../spec.md), *Which feeds*

- Add the remaining feeds on the fastsign.dev homepage to `feeds.json`, in batches of about ten, each batch its own pull request.
  - Use the final URL (redirects resolved once by hand).
  - Use the existing `sources.json` slug when the feed is that **Source**. Otherwise use a new slug from `suggestSlug` that passes the slug rules.
- Measure each batch as step 03 does: `--budget 0` trial builds before and after, and the new IPA URL count in `PR.md`.
- A batch with more than 1,000 new IPA URLs is not added in that pull request. `PR.md` hands it to the maintainer for a local seed run first.
- Leave out a link that is dead or not an AltStore-format feed, with one line in `PR.md` saying why.
- `docs/design.md` *Feeds*: the count of feeds read, updated per batch.

**Acceptance**

- After the last batch, every AltStore-format feed on the homepage is in `feeds.json`, or a merged `PR.md` line says why not.
- Each batch's comparison shows no published **Facts key** in a different **Source**.
- `npm test` passes, including the real `feeds.json` check.

## Comments

- 2026-12-28: driftywinds is still open from step 03: add it under `ramramzz`, or leave it out.

# 02: source:check for one feed

Status: ready-for-agent
Blocked by: 01, collect-step/02, feed-collector/01

Spec: [../spec.md](../spec.md)

Test-first, against saved fixtures (a small **Aggregate Repo**, a published `index.json` and **Source Files**, feeds) served by a fake `fetch`.

- `scripts/check-source.js` and `npm run source:check -- <feed URL> [--slug <slug>]`, with every check in the spec's *`source:check`*. It reuses the slug checker from collect-step/02 and the feed parser from feed-collector/01; it adds no rule of its own about slugs or feed shapes.
- It reads only public data: `aggregateURL`, the feed, and `baseURL`'s `index.json` and **Source Files**, plus up to 3 IPAs. It never opens `.cache/`, `_state/` or a token.
- The check step in `test.yml`: one run per added or changed public line in `feeds.json`; a `"private"` line is skipped with a note.
- `docs/design.md`: change "a hand-written rule can move an owner's repository into a named **Source**" to the spec's decision 11, and describe the check under *Contributing*.
- Update both guides and the template: the check report replaces the pasted URL, `name` and `identifier`.

**Acceptance**

- A feed whose **Entries** are already published in a **Developer Source** reports that they stay there, and the check passes.
- A slug that breaks a rule fails and the report suggests one from the feed's `name`; a feed whose URL or `identifier` is already in `feeds.json` fails; a document that is not a feed fails.
- A feed whose slug is a `sources.json` slug passes only when its **Entries** really belong to that **Source** (the same **Download Origin** rules); otherwise it fails and says which **Source** they belong to.
- A feed with 1,001 download URLs that are in no published **Source File** is reported as needing a seed.
- In every test, the fake `fetch` sees only the feed's host, the **Aggregate Repo**, `baseURL` and the IPA hosts, and nothing is written under `.cache/`.

## Comments

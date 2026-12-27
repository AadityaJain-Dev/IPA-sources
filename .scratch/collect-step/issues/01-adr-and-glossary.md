# 01: ADR-0004 and the new terms

Status: ready-for-agent
Blocked by: nothing

Spec: [../spec.md](../spec.md)

Documentation only.

- Write `docs/adr/0004-read-only-json.md`, recording roadmap decisions 1, 4, 5 and 6:
  - This repository reads only the **Aggregate Repo** and AltStore-format feeds. Contributors submit a feed; scraping, hosting and keeping it working is the feed owner's job.
  - A GitHub project that publishes its own source JSON is an ordinary feed.
  - The three **Wanted Lists** are open to anyone and never fetched.
  - A **Bridge** is built elsewhere for a **Wanted List** entry, and becomes an ordinary feed once listed.
  - The three reasons to read feeds at all (single point of failure, missed apps, contributors).
  - The options weighed: stay on the **Aggregate Repo** only; read GitHub, Telegram and websites here; read only JSON.
  - The attribution order in the spec's *Decisions*: `sources.json` rules first, then a frozen `sourceSlug`.
- Add an update to ADR-0001:
  - ADR-0004 reopens its first rejected option.
  - Attribution by **Download Origin** stands for every named **Source**. An **Entry** no named **Source** claims goes to the feed that first listed it.
- Update `GLOSSARY.md`:
  - Add **Upstream** (the **Aggregate Repo** or a feed in `feeds.json`), **Collector** (code that reads one kind of **Upstream**; there are two), **Bridge**, **Wanted List** and **Backend**.
  - Broaden **Source** so it no longer says only the **Aggregate Repo** collects **Entries**.
  - Copy the wording from the roadmap's *Terms* section. If it differs from these gists, the roadmap wins. Skip **Backend** if private-state/01 already added it.
- `docs/design.md`, *Non-goals (decided)*: add the boundary (reads only the **Aggregate Repo** and AltStore-format feeds; never hosts an IPA, scrapes a website or runs a Telegram client), linking ADR-0004.

**Acceptance**

- `docs/adr/0004-read-only-json.md` exists and names decisions 1, 4, 5 and 6.
- ADR-0001 has an update section linking ADR-0004.
- `GLOSSARY.md` has **Upstream**, **Collector**, **Bridge**, **Wanted List** and **Backend**, each with an _Avoid_ line. No glossary entry still says **Entries** come only from the **Aggregate Repo**.
- `docs/design.md` *Non-goals* states the boundary and links ADR-0004.
- `npm test` passes.

## Comments

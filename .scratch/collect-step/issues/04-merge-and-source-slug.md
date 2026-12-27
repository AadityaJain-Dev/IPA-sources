# 04: Merge by Facts key, sourceSlug, and Sources named by feeds

Status: ready-for-agent
Blocked by: 02, 03

Spec: [../spec.md](../spec.md), *Decisions* and *Collect*

Test-first, with a fake feed **Collector** in the tests (results `feed:<slug>` with `meta`).

- **Merge** in `src/collect.js`:
  - by **Facts key** (`factsKey`, `src/facts-store.js`), never by raw URL
  - a feed's copy wins over the **Aggregate Repo**'s; between two feeds, the slug that sorts first
  - the newest real URL is kept
  - the merged list keeps input order (`aggregate` first, then feeds in slug order, each in its own order)
- **sourceSlug**: when the archive adds an **Entry** for the first time and a feed listed it, it stores that feed's slug (the first in slug order). It never changes afterwards. entry-archive/01 already keeps the first `sourceSlug` on merge.
- **Classify** (`classifyEntries`, `src/sources.js`): the `sources.json` rules, then **Developer Source** for GitHub releases, then `sourceSlug`, then **Unclassified** (roadmap decision 33). A `sourceSlug` that names no feed in `feeds.json` any more goes to **Unclassified** and is reported.
- **Sources named by feeds**: a `feeds.json` slug that is not in `sources.json` gets a record from the feed's `meta`:
  - `name` and `website` (the slug when missing)
  - `kind: "repository"`
  - `iconFrom: { catalog: <feed URL> }`, left out for a private feed
  - the Standard **Trust Level**

  One with no **Entries** gets no Source File and a report line.
- **Order** (roadmap decision 16): `orderedSources` sorts named **Sources** (`sources.json` and `feeds.json`) by slug, then **Developer Sources** by name, then **Unclassified**.
- `docs/design.md`:
  - *Pipeline*: the merge, and *Classify*'s order
  - *Sources*: feed-named **Sources**, `sourceSlug`, the order
  - *Outputs*: `index.json`'s **Source** order
  - *Run report*: the two new lines
- Touches `src/collect.js`, `src/sources.js`, `src/pipeline.js`.

**Acceptance**

- One IPA listed under two fastsign tokens, once by the **Aggregate Repo** and once by a fake feed, gives one **Entry** with the newest URL and the feed's fields.
- A feed **Entry** on an unknown host lands in the feed's **Source**. One on a `sources.json` host lands in that **Source**.
- An **Entry** first archived from the **Aggregate Repo** stays in its **Developer Source** after a feed lists it too.
- A GitHub-release **Entry** that a feed lists first goes to its **Developer Source**, not to the feed's **Source**.
- A feed-named **Source** takes its name and website from `meta`. With no **Entries**, it writes no file and gets a report line.
- With no feeds, the fixture build's Source Files are byte-identical to before. `index.json` differs only in the order of **Sources**.

## Comments

# Decide an Entry's Source from its Download Origin, not its developerName

The **Aggregate Repo** has no field that names the **Source** of an **Entry**. `developerName` holds 762 different values, and they mix three things: **Source** names ("AppTesters IPA Repo", "@kamohacks"), real **Developers** ("Riley Testut"), and merged lists ("AppDB / DPixel / zxcvbn's tweaked IPAs / …"). So we decide the **Source** from where the download link points, through a hand-maintained `sources.json`:

- a fastsign.dev Telegram handle
- a GitHub `owner/repo`
- a host

Slugs in `sources.json` are written once and never changed. Anything that matches no rule goes into **Unclassified**.

## Considered Options

- **Group by `developerName`**: rejected, because it gives 762 messy files and is not the **Source** at all.
- **Fetch the 60 upstream repository feeds directly** (their URLs are listed on fastsign.dev): exact attribution, but 60+ fetches and formats to keep working. It also wouldn't cover the Telegram and website **Sources**, which exist only through the **Aggregate Repo**.

## Consequences

About 220 **Entries** that link to an app's own GitHub releases (UTM, Provenance…) can't be traced to the **Source** that listed them, so they land in **Unclassified** until someone adds rules.

## Update 2026-12-22: Developer Sources

An **Entry** that matches no rule but links to an app's own GitHub releases now goes to a **Developer Source**: one per GitHub owner, slug `github-<owner>`, named after the owner's most common `developerName`, with the owner added when that name doesn't look like the owner. The download link still decides; it is just read as "this developer published it". An owner already used by exactly one hand-made **Source** goes to that **Source**. Hosts that serve one developer's own builds got hand-written **Sources**, so **Unclassified** keeps only **Entries** on shared hosts (18 of them that day, against 273 before).

- **Fetch the upstream feeds to find which feed listed each Entry** was tried: all 273 were found in 47 feeds, but it needs 50+ fetches a day, pinned choices in `_state/`, and a rule for **Entries** that several feeds list. Rejected as too much machinery for about 1.7% of the **Entries**.
- **Group by the text of `developerName`** was rejected again: one owner's **Entries** spell it several ways, which would split one developer over several **Sources**. The owner is the key; `developerName` only gives the display name.

This makes about 190 small **Source Files**, most with one app. The index page lists them after the hand-made **Sources**.

## Update 2026-12-27: feeds are read too

[ADR-0004](0004-read-only-json.md) reopens the first rejected option above: this repository will read AltStore-format feeds directly, mainly so that it does not depend on the **Aggregate Repo** alone, and so that contributors can add **Sources**.

Attribution by **Download Origin** stands for every named **Source**, meaning one in `sources.json`. An **Entry** no named **Source** claims goes to its **Developer Source** when it is a GitHub release, and otherwise to the **Source** of the feed that first listed it. An **Entry** first seen only through the **Aggregate Repo** has no such feed, so it is attributed as before.

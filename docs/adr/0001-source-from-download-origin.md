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

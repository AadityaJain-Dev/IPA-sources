# 05: Offer the feeds to IPA-sources

Status: ready-for-human
Blocked by: 02

Spec: [../spec.md](../spec.md)

- For each site's feed, either open a pull request in IPA-sources adding one line to `feeds.json` (with `source:check`'s report), or send the URL privately to IPA-sources' maintainer, who adds `"<slug>": "private"` to `feeds.json` and the URL to the **Backend**'s `bridges.json`.
- One slug per site, following IPA-sources' slug rules.

**Acceptance**

- IPA-sources' `source:check` passes on each feed URL, and after the maintainer merges, each site's builds are published in IPA-sources as an ordinary feed's.

## Comments

# 04: Publish the feed and offer it to IPA-sources

Status: ready-for-human
Blocked by: 03, IPA-sources contributing/07

Spec: [../spec.md](../spec.md)

A step of the separate project, not of IPA-sources.

- Read IPA-sources' `wanted/github.json` from `main` each run; add per-repository config where needed (JellyBook: Release builds only; Zangetsu: both iOS and Apple TV builds).
- Publish the feed over HTTPS on a daily schedule.
- Offer it to IPA-sources: a pull request adding one line to `feeds.json` (with `source:check`'s report), or the URL sent privately to the maintainer for the **Backend**'s `bridges.json`.

**Acceptance**

- The feed opens in AltStore, SideStore and Feather without errors, and a new release shows up in it on the next daily run.
- IPA-sources' `source:check` passes on the feed URL.

## Comments

# 01: Site data collections

Status: ready-for-agent
Blocked by: nothing

Spec: [../spec.md](../spec.md), *One site-data step*

Test-first. A plain module, `src/site-data.js`, with fixtures shaped like today's facts store and the [ipa-reread](../../ipa-reread/spec.md) version 2 records and pass stores.

- Builds **Apps** (by real bundle ID, across **Sources**), **Variants** and versions, tweaks (by name, with distinct builds by checksum and the apps carrying them), developers (by `artistId`) and **Source** figures.
- Writes only the display fields each page needs into the build's site-data folder (see [website-framework](../../website-framework/spec.md) *Build order*). Never raw records, checksums, tweak-file strings or permissions.
- Works with version 1 records alone (fields missing, no errors).

**Acceptance**

- Tests cover: one app in two **Sources**, a tweak shared by many apps, a developer with two apps, version 1 only, and a check that no forbidden field reaches the output.

## Comments

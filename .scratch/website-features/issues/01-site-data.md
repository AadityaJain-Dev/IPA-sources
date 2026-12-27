# 01: Site data collections

On hold (2026-12-27): the website stays as it is until the IPA re-read and the move to the Backend are done; then it is redesigned. See roadmap decision 23.

Status: needs-triage
Blocked by: the website redesign (on hold)

Spec: [../spec.md](../spec.md), *One site-data step*

Test-first. A plain module, `src/site-data.js`, with fixtures shaped like today's facts store and the [ipa-reread](../../ipa-reread/spec.md) version 2 records and pass stores.

- Builds **Apps** (by real bundle ID, across **Sources**), **Variants** and versions, tweaks (by name, with distinct builds by checksum and the apps carrying them), developers (by `artistId`) and **Source** figures.
- Writes only the display fields each page needs into the build's site-data folder (see [website-framework](../../website-framework/spec.md) *Build order*). Never raw records, checksums, tweak-file strings or permissions.
- Works with version 1 records alone (fields missing, no errors).
- Open: the version 2 record and pass-store shapes come from ipa-reread 04 and 12–16. Pin them in the fixtures, or block this step on those steps.

**Acceptance**

- Tests cover: one app in two **Sources**, a tweak shared by many apps, a developer with two apps, version 1 only, and a check that no forbidden field reaches the output.

## Comments

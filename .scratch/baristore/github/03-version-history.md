Offer older versions an AltSource lists, not only the newest

**Issue type:** Feature request

**Description**

AltSource apps list their builds in `versions[]`, newest first. BariStore reads only the first one (`parse_source()`: `_list(a, "versions")[:1]`), so an older build can't be installed even when the source still lists it. People often need an older build: the newest one breaks a feature, needs a newer iOS, or doesn't sign with their setup.

Proposal:

- read every entry of `versions[]` (with a sensible cap per app), skipping versions without a download URL and exact repeats
- in `_build()`, treat a version as a duplicate only when its source, channel, version and download URL all match. Today any second version from the same source and channel is dropped
- `offer()` compares an installed app with the newest version its source and channel list, so installing an older build then offers the newest as an update
- "Choose a version" lists them all, grouped by source, newest first. The page still opens on the newest stable version
- as a bonus, a refresh can download a cleared IPA again for an older build that the source still lists

Steps to see it: add `https://ipa-sources.aadityajain.dev/sources/apptesters-ipa-repo.json`, where many apps list several versions, and open an app's "Choose a version". Expected: every version the source lists. Actual: only the newest.

**Diagnostics**

BariStore 1.7.2. Feather and Ksign show a source's older versions in a version history.

- [x] I wrote the title and description in English.

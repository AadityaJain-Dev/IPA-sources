# 02: Build Entries from GitHub assets

Status: ready-for-human
Blocked by: 01

Spec: [../spec.md](../spec.md)

A step of the separate project, not of IPA-sources. Test-first.

- Read each new asset's IPA with range requests, keep the result per asset so it is never read twice, and fill the spec's *Building the Entry* table. A prerelease starts its `localizedDescription` with "Pre-release".
- Group versions into apps by bundle ID, newest first, with no repeated `version`+`buildVersion`.

**Acceptance**

- An asset becomes an **Entry** with the IPA's bundle ID and version; an unreadable one is logged and left out.
- Running twice reads no IPA a second time.

## Comments

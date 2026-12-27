# 03: Assets replaced under the same URL

Status: ready-for-human
Blocked by: 02

Spec: [../spec.md](../spec.md)

A step of the separate project, not of IPA-sources. Test-first.

- Track asset `id` and `updated_at` in the project's state; read the IPA again and replace the version when `updated_at` changes.

**Acceptance**

- A changed `updated_at` gives the new version in the same app, and the URL appears once in the feed.

## Comments

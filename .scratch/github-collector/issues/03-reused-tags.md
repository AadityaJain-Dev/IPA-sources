# 03: Assets replaced under the same URL

Status: ready-for-agent
Blocked by: 02

Spec: [../spec.md](../spec.md)

Test-first.

- Track asset `id` and `updated_at`; re-inspect and replace on change.

**Acceptance**

- A changed `updated_at` gives a new version in the same **App**, and the archive keeps one line for the URL.

## Comments

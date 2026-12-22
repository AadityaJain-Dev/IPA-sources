# 01: Read releases and committed files

Status: ready-for-agent
Blocked by: collect-step/05

Spec: [../spec.md](../spec.md)

Test-first against recorded API responses.

- The `github` **Upstream** fields and their checks; list IPA assets from releases (pagination, ETag, drafts skipped, prereleases marked, `assets` filter) and from `file` commits.
- No **Entries** yet: the output is a list of assets with their URLs and dates.

**Acceptance**

- Fixtures for a normal repo, one with APKs beside the IPA, one with a `file` shape, and a `304`.

## Comments

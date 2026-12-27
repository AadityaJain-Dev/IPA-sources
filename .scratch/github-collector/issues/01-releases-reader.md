# 01: Read releases and committed files

Status: ready-for-human
Blocked by: nothing

Spec: [../spec.md](../spec.md)

A step of the separate project, not of IPA-sources. Test-first against recorded API responses.

- First, re-measure the spec's table: which repositories on `wanted/github.json` (or in the table, until that list exists) publish IPAs, and which the Aggregate Repo already carries. Write the result into the spec.
- The project's per-repository config (`shape`, `path`, `assets`, overrides) and its checks.
- List IPA assets from releases (pagination, ETag, drafts skipped, prereleases marked, `assets` filter) and from `file` commits.
- No **Entries** yet: the output is a list of assets with their URLs and dates.

**Acceptance**

- The spec's table is replaced by one measured on the day.
- Fixtures for a normal repository, one with APKs beside the IPA, one with a `file` shape, and a `304`, each give the expected asset list.

## Comments

# 04: Open feeds and Bridges to contributors

Status: ready-for-agent
Blocked by: 03, feed-collector/04

Spec: [../spec.md](../spec.md)

Test-first.

- The *A feed or Bridge Upstream* checks, with the 1,000-IPA rule.
- Guides: feeds open, with an example `upstreams/` file; Bridges can be offered, and approved by the maintainer.

**Acceptance**

- A contributed feed whose links point to `github.com/<owner>/…` reports that its builds join `github-<owner>`, and no published **Entry** moves.
- A feed with more than 1,000 unread IPAs is reported as needing a seed.

## Comments

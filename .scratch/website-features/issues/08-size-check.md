# 08: File-count and size check

Status: ready-for-agent
Blocked by: website-framework/04

Spec: [../spec.md](../spec.md), *Risks*

- The build counts files and bytes in `site/` and writes both to the run report. It warns at 80% of the Worker's static-asset limits (file count and size per file; check the current numbers and write them into `docs/github-limits.md` or a Cloudflare section).

**Acceptance**

- Tests for the warning threshold. The report shows the counts.

## Comments

# 08: File-count and size check

On hold (2026-12-27): the website stays as it is until the IPA re-read and the move to the Backend are done; then it is redesigned. See roadmap decision 23.

Status: needs-triage
Blocked by: website-framework/04

Spec: [../spec.md](../spec.md), *Risks*

- The build counts files and bytes in `site/` and writes both to the run report. It warns at 80% of the Worker's static-asset limits (file count and size per file; the current numbers are already in `docs/design.md` ~356: 20,000 files, 25 MiB per file; check them again).

**Acceptance**

- Tests for the warning threshold. The report shows the counts.

## Comments

# 04: Tweak stats and tweak pages

On hold (2026-12-27): the website stays as it is until the IPA re-read and the move to the Backend are done; then it is redesigned. See roadmap decision 23.

Status: needs-triage
Blocked by: 01, website-framework/02

Spec: [../spec.md](../spec.md), *Tweaks*

- Tweak names, categories and descriptions are automatic. Nothing waits on the maintainer to fill a file (roadmap decision 21).
- Maker patches are found automatically: the same file name with different contents in many apps (decision 20).
- `tweak-overrides.json` at the root (not `config.json`): `ignore` and `include` maps, each entry with a reason, matched by file name or by `sha256:<hash>`. The file always wins over the rule (decision 20). If no earlier step has built the rule and the file, this step does, with schema validation in tests.
- A stats page:
  - a ranking by distinct tweak builds
  - category filters
  - maker patches shown apart
- `/tweaks/<name>/` pages: the automatic description and feature list; the apps and **Sources** carrying it; versions over time.
- Whether a prototype for the maintainer's OK comes first is to be discussed with the redesign.

**Acceptance**

- `tweak-overrides.json` is validated, and an entry wins over the automatic rule both ways (by file name and by `sha256:`). Pages work with and without a description, and the output checks pass.

## Comments

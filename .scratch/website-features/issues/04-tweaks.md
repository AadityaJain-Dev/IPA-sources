# 04: Tweak stats and tweak pages

Status: ready-for-agent
Blocked by: 01, website-framework/02

Spec: [../spec.md](../spec.md), *Tweaks*

- `tweaks.json` on `main`: its schema, validation in tests, and a starting file with the top tweaks listed by count and their categories left for the maintainer to fill.
- A stats page:
  - a ranking by distinct tweak builds
  - category filters
  - maker patches shown apart
- `/tweaks/<name>/` pages: the description from `tweaks.json`, or the automatic feature list; the apps and **Sources** carrying it; versions over time.
- Prototype first for the maintainer's OK.

**Acceptance**

- `tweaks.json` is validated. Pages work with and without a description, and the output checks pass.

## Comments

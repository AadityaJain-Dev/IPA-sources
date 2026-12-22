# 01: Guides, issue forms, PR template and PR tests

Status: ready-for-agent
Blocked by: nothing

Spec: [../spec.md](../spec.md)

Ships only what works the day it lands. At that point a **Source** can be added in two ways, and the guides say so: a pull request with a `match` rule for **Entries** that are in the **Aggregate Repo** but land in **Unclassified** (show how to find the **Download Origin** in `repo.json` and the run report), or an "Add a Source" issue for anything else, which waits for its **Collector** or a **Bridge** (link the roadmap). A developer whose GitHub releases are in the **Aggregate Repo** already has a **Developer Source**; a better name is a "Fix a Source" issue.

- `CONTRIBUTING.md`, `CONTRIBUTING-AGENTS.md`, the one-line pointer in `AGENTS.md`, a "Contributing" line in `README.md`.
- The issue forms and `config.yml`; the pull request template (until step 02, the check line reads "quote the matching `repo.json` **Entries**: count and two example download URLs").
- `test.yml` without the check step.
- A short *Contributing* section in `docs/design.md`, and `test.yml` under *Workflow*.

**Acceptance**

- Neither guide describes anything not built; both use the glossary's terms and link instead of repeating.
- `test.yml` triggers on `pull_request` only, has `contents: read`, and passes on its own pull request.
- The issue forms are valid GitHub issue-form YAML.

## Comments

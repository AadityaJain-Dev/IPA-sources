# 01: Contribution guides, templates and PR tests

Status: ready-for-agent

Spec: [../spec.md](../spec.md), Design parts 1–3 and decisions 1–12, 17, 20. Ships only what works today: nothing here needs a **Collector**, the per-Source files (ticket 02) or `source:check` (ticket 03).

## What to build

- `CONTRIBUTING.md` at the root, for people, with the sections in Design part 1. For **Sources** it describes what works today:
  - A **Source** whose builds are in the **Aggregate Repo** but land in **Unclassified** can get its own **Source** by a pull request that adds a record to `sources.json` (slug, name, kind, `match`, `website`, icon and `iconFrom`). Show how to find the **Download Origin** in `repo.json` and the run report.
  - A developer whose own GitHub releases are in the **Aggregate Repo** already has a **Developer Source** (`github-<owner>`); nothing to add. A better display name is a "Fix a Source" issue.
  - Every other **Source** (a feed, GitHub repository, Telegram channel or website not in the **Aggregate Repo**) is a request through the "Add a Source" issue form. Say plainly that it waits for its **Collector**, and link the spec.
  - Refusal criteria, never moving published **Entries**, slug rules, icons, **Trust Level** suggestions, ownership by link back, and removal, as in the spec's decisions.
- `CONTRIBUTING-AGENTS.md` at the root, for agents, as in Design part 1, imperative and short, every rule with its reason, like `AGENTS.md`. Until ticket 03 there is no `source:check`; tell the agent to run `npm test` and to quote the matching `repo.json` **Entries** (count and two example download URLs) in the PR instead.
- One line in `AGENTS.md` pointing to `CONTRIBUTING-AGENTS.md`. A "Contributing" line in `README.md` linking to `CONTRIBUTING.md`.
- `.github/ISSUE_TEMPLATE/` issue forms (Add a Source, Fix a Source, Remove my Source, Bug report, Feature request) and `config.yml` with `blank_issues_enabled: false`.
- `.github/pull_request_template.md` with the checklist in Design part 2 (the `source:check` line says "or the quoted `repo.json` Entries" until ticket 03).
- `.github/workflows/test.yml` as in Design part 3, without the `source:check` step (ticket 03 adds it).

## Acceptance

- Both guides use the glossary's terms and link to `GLOSSARY.md`, `docs/design.md`, `docs/store-compatibility.md`, `.scratch/closed.md` and `AGENTS.md` rather than repeating them.
- Nothing in either guide describes a feature that is not built.
- `test.yml` has `permissions: contents: read`, triggers on `pull_request` only (never `pull_request_target`), and passes on this branch.
- The issue forms are valid GitHub issue-form YAML.
- `docs/design.md` gets a short *Contributing* section pointing to the guides and naming `test.yml` under *Workflow*.

## Comments

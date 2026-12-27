# 01: Guides, issue forms, PR template and PR tests

Status: ready-for-agent
Blocked by: 07, collect-step/02

Spec: [../spec.md](../spec.md)

Ships only what works the day it lands. The guides describe `sources.json` (the maintainer's list for the **Aggregate Repo**, which contributors do not edit), `feeds.json` with its slug rules (from collect-step/02) and the **Wanted Lists** (from 07). If feeds are not read yet when this lands (feed-collector/02), the guide says so in one line and links the roadmap.

- `CONTRIBUTING.md`, `CONTRIBUTING-AGENTS.md`, the one-line pointer in `AGENTS.md`, a "Contributing" line in `README.md`, all as the spec's *The guides*.
- The issue forms and `config.yml`, as the spec's *Issue forms*; the pull request template. Until step 02, the template's check line reads "paste the feed URL and its `name` and `identifier`".
- `test.yml` without the check step.
- `test/contributing.test.js`, reading the files as text (no YAML parser, no new dependency):
  - `test.yml` triggers on `pull_request`, never `pull_request_target`; has `contents: read`; uses `node-version-file: .nvmrc`, `npm ci` and `npm test`; names no `secrets.`.
  - every form in `.github/ISSUE_TEMPLATE/` except `config.yml` has top-level `name:`, `description:` and `body:`; every `- type:` is one of `markdown`, `textarea`, `input`, `dropdown`, `checkboxes`; every item that is not `markdown` has an `id:` and a `label:`.
  - `config.yml` has `blank_issues_enabled: false`.
- `docs/design.md`: a short *Contributing* section (the three kinds of pull request, the guides, the forms), and `test.yml` under *Workflow*.

**Acceptance**

- `npm test` passes, including `test/contributing.test.js`; removing `contents: read` from `test.yml`, or the `id:` of one form field, makes it fail.
- Neither guide describes anything not built; both use the glossary's terms and link instead of repeating. Neither mentions `upstreams/`, requested **Sources** or Bridge approval.
- Maintainer checks after the pull request is opened (an agent cannot): `test.yml` runs green on it, and every form shows on GitHub's "New issue" page.

## Comments

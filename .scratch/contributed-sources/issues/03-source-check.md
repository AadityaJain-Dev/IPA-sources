# 03: `source:check` for match rules

Status: ready-for-agent

Spec: [../spec.md](../spec.md), Design part 5 (the checks that need no **Collector**), decisions 8, 18 and 22. Needs ticket 02. Test-first, against a saved `repo.json` fixture and a fake host.

## What to build

- `npm run source:check -- <slug>` (`scripts/check-source.js`), Node built-ins only. It prints a markdown report and exits 1 on any failure.
- Checks:
  - The file loads with the same rules as the build, its name matches its slug, and the icon and `iconFrom` come as a pair.
  - Fetch `repo.json` once (bot User-Agent, size limit as in the build). Classify every **Entry** with and without this **Source**'s file.
  - Fetch the live `<baseURL>/index.json`. Any **Entry** that would move out of a **Source** listed there fails the check, with the **Entry**'s name, download URL and current **Source** (never move published **Entries**).
  - Report how many **Entries** each `match` rule takes, with two example download URLs. A rule that takes none is a warning.
- Add the step to `test.yml` for every slug added or changed under `sources/` in the pull request. Network failures are reported as such, not as a passed check.
- Update both guides and the PR template: the check replaces the quoted `repo.json` **Entries**.
- Describe the check in `docs/design.md`.

## Acceptance

- A new rule that takes only **Unclassified** **Entries** passes.
- A rule that takes **Entries** from a published **Developer Source** fails, naming that **Source**.
- The check never writes to `.cache/_state/` or the `publish` branch.

## Comments

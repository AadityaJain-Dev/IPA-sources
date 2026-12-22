# 05: Open GitHub repositories to contributors

Status: needs-triage

Spec: [../spec.md](../spec.md), Design part 5, decisions 16 and 21. Needs ticket 03 and the GitHub **Collector** ([direct-sources](../../direct-sources/spec.md) part 1).

## What to build

- A contributor can add a GitHub repository (releases, or an IPA committed to it) through the GitHub **Collector**'s fields in a **Source** file.
- `source:check` for GitHub: the repository exists and is public, its releases (or the committed file) hold at least one `.ipa`, up to 3 IPAs reachable with one partial read each, and the unread-IPA count with the 1,000 rule. Use anonymous API requests with conditional headers; in the workflow, use `GITHUB_TOKEN` read-only.
- A repository whose owner already has a **Developer Source** adds its builds there (no new **Source**, no moved **Entries**). The report says so, and points to a "Fix a Source" issue for the display name.
- Mark GitHub repositories as open in both guides.

## Acceptance

- One of the 17 apps in [direct-sources](../../direct-sources/spec.md) can be added by a pull request with only a **Source** file and its icon, and appears on the next daily run.

## Comments

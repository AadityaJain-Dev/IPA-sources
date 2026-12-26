# 01: ADR and docs

Status: ready-for-agent
Blocked by: nothing

Spec: [../spec.md](../spec.md)

Documentation only.

- `docs/adr/0005-private-state-public-code.md`: why `_state` is private and the code is public, and why a private repository instead of R2. If 0005 is taken, use the next free number.
- `AGENTS.md`: the rules that mention `publish` and `_state` say where state lives once step 04 lands. Keep "never commit `repo.json`", and add "never copy anything from the data repository into this repository, an issue or a PR".
- `docs/github-limits.md`: a line on the private repository's size guidance.

## Comments

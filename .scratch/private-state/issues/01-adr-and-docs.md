# 01: ADR

Status: ready-for-agent
Blocked by: nothing

Spec: [../spec.md](../spec.md)

Documentation only: one new ADR. The `AGENTS.md` and `docs/github-limits.md` edits moved to step 04, because docs describe the **Backend** only once it is in use (roadmap decision 12).

- `docs/adr/0005-private-state-public-code.md` (0004 is reserved for collect-step; if 0005 is taken, use the next free number): why `_state` is private and the code is public, and why a private repository instead of R2.
- Call the private repository the **Backend**. Say its name comes from the repository secret `BACKEND_REPO` (a secret, so Actions masks the name in public logs) and is never written into code, config or docs. Never write the name itself.
- Say what the **Backend** holds (the spec's state-file list, including `hosts.json`, avatars and `bridges.json`) and the order of writes (the **Backend** before `publish`).

**Acceptance**

- The ADR exists in the repo's ADR format, links the spec's reasons, and contains no repository name for the **Backend**.

## Comments

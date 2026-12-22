# 06: "Not updated since" for broken Upstreams

Status: ready-for-agent
Blocked by: collect-step/05

Spec: [../spec.md](../spec.md)

Test-first.

- Last good read per **Source** in `index.json`; the label on the index page after 14 days.
- `docs/design.md`, and a line in `CONTRIBUTING.md` (what happens when your **Source** breaks).

**Acceptance**

- A **Source** whose only **Upstream** fails for 15 days keeps its **Entries**, shows the label, and the run stays green.

## Comments

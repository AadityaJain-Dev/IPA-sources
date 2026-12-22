# 01: ADR-0004 and the new terms

Status: ready-for-agent
Blocked by: nothing

Spec: [../spec.md](../spec.md)

Documentation only.

- Write `docs/adr/0004-read-upstreams-directly.md`: the decision, the three reasons, the options (stay on the **Aggregate Repo** only; replace it at once; read both and keep attribution by **Download Origin**), and the boundary (no hosting, scraping or Telegram client; **Bridges** instead).
- Add an update to ADR-0001: its first rejected option is reopened by ADR-0004; attribution by **Download Origin** stands, with `sourceSlug` for **Bridges**.
- Update `GLOSSARY.md`: add **Upstream**, **Collector** and **Bridge**; broaden **Source** as the roadmap says.
- Add *Collect* to the pipeline in `docs/design.md` as planned work, marked so.

**Acceptance**

- The glossary terms match the roadmap's wording, with an _Avoid_ line each.

## Comments

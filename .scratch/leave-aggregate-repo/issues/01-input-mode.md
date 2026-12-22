# 01: The input setting

Status: ready-for-agent
Blocked by: feed-collector/02

Spec: [../spec.md](../spec.md)

Test-first.

- `input` in `config.json` with the three modes; in `own`, the **Aggregate Repo**'s failure is an **Upstream** failure, and it is read only for **Sources** without a direct **Upstream**.
- Update `docs/design.md` (*Pipeline*, *Config*).

**Acceptance**

- With a fake failing **Aggregate Repo**, `aggregate` stops publishing and `own` publishes from the archive and the other **Upstreams**.

## Comments

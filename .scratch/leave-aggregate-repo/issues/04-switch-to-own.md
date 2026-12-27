# 04: Run both, then switch

Status: ready-for-human
Blocked by: 02, feed-collector/05

Spec: [../spec.md](../spec.md), *Switch rule*

The maintainer's call: it changes what the daily run depends on, and it needs 14 days of watching.

- Set `input` to `both` and watch the coverage table. When the switch rule holds, set `own`.
- `docs/design.md` *Pipeline*: record the switch date and the **Sources** still read from the **Aggregate Repo**.

**Acceptance**

- The switch commit names the 14 days of 99% coverage (from `_state/coverage.json`) and lists the **Sources** still read from the **Aggregate Repo**.
- The first daily run in `own` is green, and its Source Files keep every slug and **Variant ID**.

## Comments

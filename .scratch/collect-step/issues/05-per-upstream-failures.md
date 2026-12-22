# 05: Per-Upstream failures and sanity check

Status: ready-for-agent
Blocked by: 04

Spec: [../spec.md](../spec.md)

Test-first.

- `_state/upstreams.json`: per **Upstream**, the last good read date and **Entry** count.
- A failed or shrunken **Upstream** keeps its archived **Entries**, appears in the report, and does not stop the run.
- Update `docs/design.md` (*Pipeline*, *Outputs on the `publish` branch*).

**Acceptance**

- A fake **Upstream** that throws, then one that returns a tenth of its previous count, each leave the run green with their **Entries** still published and a report line.

## Comments

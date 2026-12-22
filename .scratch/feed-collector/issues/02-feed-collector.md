# 02: The Feed Collector

Status: ready-for-agent
Blocked by: 01, collect-step/05

Spec: [../spec.md](../spec.md)

Test-first against the fake host in `test/helpers/fake-host.js`.

- Read every `feed` **Upstream** with the rules in *Reading a feed*; conditional requests; results into *Collect*.
- Add `feed` to `collectors` in `config.json` (on).
- Update `docs/design.md`.

**Acceptance**

- A `304` costs no parse and keeps the **Entries**; an oversize, non-HTTPS or unparseable feed is a failed **Upstream** with a report line.

## Comments

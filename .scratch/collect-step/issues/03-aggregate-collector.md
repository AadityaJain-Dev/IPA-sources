# 03: The Aggregate Repo as the first Collector

Status: ready-for-agent
Blocked by: 02, entry-archive/02

Spec: [../spec.md](../spec.md)

Test-first.

- Move *Fetch* behind the **Collector** contract; add `collectors` to `config.json`; run *Collect* (one **Collector**, merge, archive) before *Classify*.

**Acceptance**

- A trial build writes byte-identical output to the build before the change.

## Comments

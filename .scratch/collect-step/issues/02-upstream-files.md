# 02: Load and check upstreams/

Status: ready-for-agent
Blocked by: per-source-files/02

Spec: [../spec.md](../spec.md)

Test-first.

- A loader for `upstreams/*.json` with every rule in *Upstream files*: file name equals `id`, known `kind`, the fields each kind needs and refuses, HTTPS only, no duplicates, `sourceSlug` names an existing **Source** (hand-written; a **Developer Source** cannot be named).
- The folder may be empty. Nothing reads the **Upstreams** yet.
- Describe `upstreams/` in `docs/design.md` and README's *Repository layout*.

**Acceptance**

- Each rule has a failing-file test with a message naming the file.

## Comments

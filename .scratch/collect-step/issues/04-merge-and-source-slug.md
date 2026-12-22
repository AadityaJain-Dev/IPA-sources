# 04: Merge by URL and classify by sourceSlug

Status: ready-for-agent
Blocked by: 03

Spec: [../spec.md](../spec.md)

Test-first, with a fake second **Collector** in the tests.

- Merge by download URL with the direct copy winning; *Classify* reads `sourceSlug` before the **Download Origin** rules.
- An **Entry** with a `sourceSlug` that names no **Source** goes to **Unclassified** and is reported.

**Acceptance**

- Same URL from two **Collectors** gives one **Entry**; a `sourceSlug` **Entry** lands in its **Source** whatever its link; an **Entry** without one is classified exactly as before.

## Comments

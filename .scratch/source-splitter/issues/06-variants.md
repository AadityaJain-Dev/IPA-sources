# 06 Fingerprints, Variant grouping and Variant ID registry

Status: ready-for-agent
Type: task
Blocked by: 04, 05

Spec: "Variants". ADR-0002, ADR-0003.

## Do
- **Fingerprint**: normalized library set minus `ignoredLibraries` + has-extensions.
- **Apps** by real bundle ID (IPA wins), **Variants** by **Fingerprint**; unverified **Entries** grouped by exact name with provisional IDs.
- **Variant ID** rules (normalization, `<real>.<tweak>[-<maker>]`, collisions `-2`), real-ID keeper (most **Entries**, pinned), registry load/save, carry-over by **Entry** membership when **Fingerprints** change, `variantOverrides`.

## Done when
- Tests: single-Variant App keeps real ID; multi-Variant App; hidden "No Plugins" build splits; older-iOS builds merge as versions; pinned IDs stable across runs; new Variant appearing later never moves the real ID; carry-over after ignore-list change; normalization examples (accents, versions, maker).

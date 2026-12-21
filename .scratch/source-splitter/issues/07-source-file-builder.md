# 07 Source File builder, Facts Summary and validation

Status: ready-for-agent
Type: task
Blocked by: 06

Spec: "Source File format", "Facts Summary", "Validation".

## Do
- Build each **Source File** (top level, apps per **Variant**, `versions[]` newest-first, repeated versions dropped, legacy and ESign fields, IPA facts override `size`/`minOSVersion`).
- Names: clash resolution within a file; labels "(TrollStore)", "(iPad)", "(Apple TV)".
- **Facts Summary** per version and app.
- Validation and safe repairs; drop and report invalid apps.

## Done when
- Tests against the fixture produce expected files; validation rejects each fatal case listed in the spec; output parses and has unique `identifier`.

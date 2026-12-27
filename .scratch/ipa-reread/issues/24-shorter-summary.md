# 24: Leave tweak details out of the Facts Summary

Status: needs-triage
Blocked by: nothing

Spec: [../spec.md](../spec.md), *Facts Summary* in [docs/design.md](../../../docs/design.md)

The maintainer (2026-12-28): what the description shows about tweaks, features and extensions means little to most people installing an app. Keep it in the **Backend**'s data, stop showing it, and come back to it if another use turns up (the website's app pages, say).

**Recommended shape** (the maintainer confirms in triage):

- Remove the `• Features:` line, the `• Tweak updated` line and the `• Extensions:` line.
- Keep the `• Tweaks:` line. It is the one line that tells two builds of the same app apart when their names match, which matters more now that a **Shared Bundle ID** puts several tweaks of one app side by side. Its versions stay.
- Keep the App ID count when it is more than 1, at the end of the iOS line: `• iOS 15.0 or later · iPhone, iPad · uses 7 App IDs`. A free Apple account can register only 10 App IDs a week, so this is the one extension fact that changes whether an install works.
- Warnings and footer stay as they are.
- The passes and their stores stay: nothing stops being read or kept. `summary-facts.js` keeps only what the remaining lines need; the code and tests for the removed lines go.

Test-first. Update *Facts Summary* in `docs/design.md` (example, *Facts*, *From the passes*) in the same change.

**Acceptance**

- No published description has a Features, Tweak updated or Extensions line.
- A build with extensions shows `uses N App IDs` on its iOS line; a build without extensions shows no count.
- The Tweaks line is unchanged.

Breaking for users: none. Description text only; no identity, version or field changes.

## Comments

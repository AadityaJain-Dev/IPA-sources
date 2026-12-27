# 24: A shorter Facts Summary, with the bundle ID

Status: ready-for-agent
Blocked by: nothing

Spec: [../spec.md](../spec.md), *Facts Summary* in [docs/design.md](../../../docs/design.md)

The maintainer (2026-12-28): what the description shows about tweaks, features and extensions means little to most people installing an app. Keep it in the **Backend**'s data, stop showing it, and come back to it if another use turns up (the website's app pages, say).

**Shape** (confirmed by the maintainer, 2026-12-28):

- Remove the `• Features:` line, the `• Tweak updated` line and the `• Extensions:` line.
- Keep the `• Tweaks:` line. It is the one line that tells two builds of the same app apart when their names match, which matters more now that a **Shared Bundle ID** puts several tweaks of one app side by side. Its versions stay.
- Keep the App ID count when it is more than 1, at the end of the iOS line: `• iOS 15.0 or later · iPhone, iPad · uses 7 App IDs`. A free Apple account can register only 10 App IDs a week, so this is the one extension fact that changes whether an install works.
- Add a `• Bundle ID:` line, after the Tweaks line, with the IPA's real bundle ID (the one the app has once installed), also on a **Variant** with a derived **Variant ID**. With a **Shared Bundle ID** it shows which installed app this one would replace. An unverified or unreadable build has none. This reverses the older rule in *Facts Summary* that the bundle ID is not listed; change that sentence.
- Warnings and footer stay as they are.
- The passes and their stores stay: nothing stops being read or kept. `summary-facts.js` keeps only what the remaining lines need; the code and tests for the removed lines go.

Test-first. Update *Facts Summary* in `docs/design.md` (example, *Facts*, *From the passes*) in the same change.

**Acceptance**

- No published description has a Features, Tweak updated or Extensions line.
- A build with extensions shows `uses N App IDs` on its iOS line; a build without extensions shows no count.
- The Tweaks line is unchanged.
- A verified build shows `• Bundle ID: <the IPA's bundle ID>`, a derived-ID **Variant** included; an unverified build shows none.

Breaking for users: none. Description text only; no identity, version or field changes.

## Comments

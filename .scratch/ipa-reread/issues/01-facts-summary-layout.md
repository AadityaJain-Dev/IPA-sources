# 01: New Facts Summary layout, from today's data

Status: ready-for-agent
Blocked by: nothing

Spec: [../spec.md](../spec.md), *How the new facts are used*

This step needs no new facts: it reorders and trims what `factsSummary` in `src/source-file.js` writes today. Test-first.

- Warnings first, only when they apply. The "Not yet verified" and "Could not be verified" lines stay at the top.
- An unchecked build (LZMA `Info.plist`) keeps its ⚠ line at the top and gets the "Partly verified" footer.
- Add the changed bundle ID note on **Variants** with a derived **Variant ID** (never on the real-ID keeper or provisional real IDs). Settle the wording against `docs/store-compatibility.md`. It says AltStore can't install it, and that in SideStore you turn off *Settings → Advanced → User Customizations → Bundle Identifier Check*. It does not say other Stores need a change (roadmap decision 19).
- `• Extensions: N (names…) · uses N+1 App IDs`. **No Extensions line** when the build has none (today's `• Extensions: none` goes). The names stay until step 18 replaces them with types.
- `• iOS 15.0 or later · iPhone, iPad` replaces the Devices line. Keep `(Source says)` where it applies today.
- Footer `✔ Verified from the IPA · <host of baseURL>` after the bullets, before the separator. "Partly verified…" for file-list-only and unchecked builds.
- Drop `• Installs as` and `• Size` from the verified layout, and `• Bundle ID` and `• Size` from the unverified one. The unverified layout keeps its iOS line.
- Update `docs/design.md` *Facts Summary* and *Store compatibility notes* (the SideStore setting's full path) in the same change.
- Touches `src/source-file.js`: see the roadmap's shared-files table.

**Acceptance**

- Tests cover: verified, partly verified, unchecked, unverified and unreadable builds; derived-ID and real-ID **Variants**; a build with no extensions (no Extensions line); TrollStore-only and not-for-iPhone warnings; the bundle ID note's exact text.
- Every Source File still passes `validateApp`.

## Comments

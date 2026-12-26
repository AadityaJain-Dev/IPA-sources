# 01: New Facts Summary layout, from today's data

Status: ready-for-agent
Blocked by: nothing

Spec: [../spec.md](../spec.md), *How the new facts are used*

This step needs no new facts: it reorders and trims what `factsSummary` in `src/source-file.js` writes today. Test-first.

- Warnings first, only when they apply. The "Not yet verified" and "Could not be verified" lines stay at the top.
- Add the changed bundle ID note on **Variants** with a derived **Variant ID** (never on the real-ID keeper or provisional real IDs). Settle the wording against `docs/store-compatibility.md`: AltStore can't install it; SideStore needs *Settings → Advanced → Bundle Identifier Check* off; other apps, any similar check.
- `• Extensions: N (names…) · uses N+1 App IDs`. The names stay until step 12 replaces them with types.
- `• iOS 15.0 or later · iPhone, iPad` replaces the Devices line. Keep `(Source says)` where it applies today.
- Footer `✔ Verified from the IPA · <host of baseURL>` (or "Partly verified…") after the bullets, before the separator.
- Drop `• Installs as` and `• Size` from the verified layout, and `• Bundle ID` and `• Size` from the unverified one. The unverified layout keeps its iOS line.
- Update `docs/design.md` *Facts Summary* in the same change.

**Acceptance**

- Tests cover: verified, partly verified, unchecked, unverified and unreadable builds; derived-ID and real-ID **Variants**; a build with no extensions; TrollStore-only and not-for-iPhone warnings.
- Every Source File still passes `validateApp`.

## Comments

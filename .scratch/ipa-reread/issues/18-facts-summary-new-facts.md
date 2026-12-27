# 18: Facts Summary with the new facts

Status: ready-for-agent
Blocked by: 01, 10, 13, 14, 15, 20

Spec: [../spec.md](../spec.md), *How the new facts are used*

Test-first, in `src/source-file.js`. Builds without version 2 facts keep the step 01 layout.

- **Tweaks:**
  - main tweaks only: what the main program `loads` (`main.loads`, step 10), minus libraries only a tweak loads
  - a version where the tweak file's strings give one
  - maker patches not listed, as step 20 decides them, with `tweak-overrides.json` winning
  - the **Fingerprint** untouched
- **Features:** at most 8, then "and N more". No line without a **Settings Bundle**.
- **Extensions:** `describeExtensions` from step 08, still with "uses N App IDs". Folder names where a type is unknown yet. No line when the build has none.
- **Tweak updated:** on a version where, compared with the next older build of the same **Variant** with the same `version` and `buildVersion`, a tweak file's checksum changed.
- `docs/design.md` *Facts Summary* updated.
- Touches `src/source-file.js`: see the roadmap's shared-files table.

**Acceptance**

- Tests cover: helpers left out, a tweak version, a maker patch left out, an `include` override shown, features cut at 8, extension types with an unknown one, "Tweak updated" shown and not shown, a version 1 build unchanged.
- Every Source File still passes `validateApp`.

## Comments

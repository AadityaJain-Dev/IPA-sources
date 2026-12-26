# 12: Facts Summary with the new facts

Status: ready-for-agent
Blocked by: 07, 08, 09

Spec: [../spec.md](../spec.md), *How the new facts are used*

Test-first, in `src/source-file.js`. Builds without version 2 facts keep the step 01 layout.

- **Tweaks:**
  - main tweaks only: libraries the main program `loads`, minus those only a tweak loads
  - a version where the tweak file's strings give one
  - maker patches (decided from step 07's findings) not listed as tweaks
  - the **Fingerprint** untouched
- **Features:** labels from the build's settings bundles, at most 8, then "and N more". No line when there are none.
- **Extensions:** types from `_state/extension-types.json` ("2 widgets, Share, Notifications"), still with "uses N App IDs". Folder names are used where a type is unknown yet.
- **Tweak updated:** on a version where, compared with the next older build of the same **Variant** with the same `version` and `buildVersion`, a tweak file's checksum changed.
- `docs/design.md` *Facts Summary* updated.

**Acceptance**

- Tests cover: helpers left out, a tweak with a version, features cut at 8, extension types with an unknown one, "Tweak updated" shown and not shown, a version 1 build unchanged.

## Comments

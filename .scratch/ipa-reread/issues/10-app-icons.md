# 10: App icons

Status: ready-for-agent
Blocked by: 02, 04

Spec: [../spec.md](../spec.md), *Separate passes* and *In Source Files*

Test-first.

- For each **App** with no stored icon (or whose newest verified build changed `iconFiles`), read the largest iPhone icon named in `iconFiles` from the newest verified build. Convert CgBI to a standard PNG: un-premultiply, BGRA → RGBA, re-deflate with a zlib header, fresh CRCs, drop the `CgBI` chunk. Store it as `_state/app-icons/<real bundle ID>.png`. A standard PNG is kept as is.
- In Source Files, `iconURL` uses our icon **only** when the **Entry** gives none. Only those icons are copied to `site/app-icons/`. A **Source**'s own icon is never replaced.
- If step 02 shows the icons are too big for the `publish` branch, store only icons a Source File uses, and leave the rest to the search spec.
- `docs/design.md` *Source File format* updated.

**Acceptance**

- Tests cover: CgBI conversion (a small fixture), a standard PNG, a missing icon, an icon only in `Assets.car` (no icon, no error), the "Entry has an icon" case unchanged, validation still passing.

## Comments

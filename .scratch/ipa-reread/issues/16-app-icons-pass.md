# 16: App icons pass

Status: ready-for-agent
Blocked by: 02, 04, 07, 12, 19

Spec: [../spec.md](../spec.md), *Separate passes* and *In Source Files*

A pass (`src/icon-pass.js`), test-first. Store: `_state/app-icons/<real bundle ID>.png` plus an index of the source build (with `checkedAt`), both registered in the state-file list through step 12 (the folder follows its index: union by file, the newer index record wins).

- For each **App** whose newest verified build has no stored icon (or changed `iconFiles`), read the largest iPhone icon it names (`readZipEntry`, step 19), convert it with `toStandardPNG` and store it. An icon only in `Assets.car` gives no icon and no error.
- In Source Files, `iconURL` uses our icon **only** when the **Entry** gives none, copied to `site/app-icons/`. A **Source**'s own icon is never replaced.
- **Apps newly published.** Today `validateApp` (`src/source-file.js`) drops an app whose `iconURL` is missing or invalid. With the fallback, those apps pass validation and appear in Source Files for the first time. That is intended. The run report counts "apps published with our icon", and tests cover an app that was dropped before and is now kept. An app with no **Entry** icon and no extracted icon is still dropped.
- If step 02 shows the icons are too big for the **Backend**, store only the ones a Source File uses.
- `docs/design.md` *Source File format*, *Validation* and *Outputs* (`site/app-icons/`) updated.
- Touches `src/source-file.js` (the `iconURL` fallback): see the roadmap's shared-files table.

**Acceptance**

- Tests cover: the fallback used only without an **Entry** icon, a **Source** icon never replaced, a formerly dropped app now kept and counted, validation still passing, a missing icon.

## Comments

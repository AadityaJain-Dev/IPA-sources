# 16: App icons pass

Status: ready-for-agent
Blocked by: 02, 04, 07, 12

Spec: [../spec.md](../spec.md), *Separate passes* and *In Source Files*

A pass (`src/icon-pass.js`), test-first. Store: `_state/app-icons/<real bundle ID>.png` plus an index of the source build.

- For each **App** whose newest verified build has no stored icon (or changed `iconFiles`), read the largest iPhone icon it names, convert it with `toStandardPNG` and store it. An icon only in `Assets.car` gives no icon and no error.
- In Source Files, `iconURL` uses our icon **only** when the **Entry** gives none, copied to `site/app-icons/`. A **Source**'s own icon is never replaced.
- Touches `src/source-file.js` (the `iconURL` fallback): see the roadmap's shared-files table. `docs/design.md` *Source File format* is updated.
- If step 02 shows the icons are too big for the repository, store only the ones a Source File uses.

**Acceptance**

- Tests cover: the fallback used only without an Entry icon, validation still passing, a missing icon.

## Comments

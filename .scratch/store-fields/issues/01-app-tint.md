# 01: An app's tint from its icon

Status: ready-for-agent
Blocked by: nothing (shared-bundle-ids 01, which keys icons by **Fingerprint**, is merged)

Spec: [../spec.md](../spec.md), *Decisions*

Test-first.

- `src/tint.js`: `tintOf(png)` → six hex digits or `null`, a pure function. It decodes a standard PNG (reuse and export what `src/cgbi.js` already has for reading and unfiltering), samples the pixels (at most about 64×64 of them), and applies the spec's rule: most common strong colour, else the average of opaque pixels, then darkened to a 3:1 contrast with white.
- The icon pass keeps `tint` in each icon's record. A record whose file exists and has no `tint` gets one in the next run's tidy step, from the stored file, with nothing downloaded.
- `src/source-file.js`: an app's `tintColor` is the **Entry**'s when it is not `000000`, else the newest build's icon `tint`, else `000000`. The existing six-hex-digit check stays.
- `docs/design.md`: the `tintColor` bullet in *Source File format*, and the icon record in the icon pass section.

**Acceptance**

- Tests with small PNG fixtures made in the test: a red icon gives a red tint; a white icon with a blue logo gives blue; a grey-only icon gives its darkened average; a pale yellow icon is darkened to 3:1 against white; a transparent icon and a broken PNG give `null`; an **Entry** tint that is not black wins.
- A trial build (`npm run build -- --out .cache/trial --budget 0`) on a copy of the **Backend** writes no tint that fails validation, and most apps with a stored icon are no longer `000000`.

Breaking for users: none. Only the colour changes.

## Comments

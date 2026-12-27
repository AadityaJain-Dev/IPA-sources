# 02: The Sources tab shows each source's own icon

Status: ready-for-agent

Work in BariStore (`../BariStore`), not in this repository. Read [the spec](../spec.md) first: it has BariStore's rules for the change. First written 2026-12-27 and never committed. It was checked again against 1.7.2.

## Problem

BariStore's Sources tab shows the real logo only for BariStore's own source. Every other source gets the same "layers" glyph on a coloured tile. `baristore/page/sources.js`, `srcIcon(s)`:

```js
return s.own ? `<img class="sq" src="logo.png" alt="">` : sq("layers", s.off ? COLOURS.grey : s.error ? COLOURS.orange : COLOURS.indigo);
```

`parse_source()` and `read_source()` in `baristore/store.py` read only `name`, `identifier`, `apps` and the news from a source. Nothing reads the source's icon, so no property in a **Source File** can fix this.

## Our JSON is already standard

Every **Source File** we publish has AltStore's source-level `iconURL`: a full `https` URL to a PNG or JPEG on our own host. `META.repoIcon`, the ESign-style copy, holds the same URL. AltStore's other optional source fields (`headerURL`, `description`, `tintColor`) aren't needed. Third-party sources may set only one of `iconURL` and `META.repoIcon`, or neither.

## Reuse what BariStore has

App icons already go through a pipeline that does what this needs. Build nothing new:

- `page/core.js`:
  - `iconUrl(u)` makes `icon?u=<url>`
  - `pic()` and `loadPic()` load pictures lazily in a small queue
  - a failed picture is remembered for two minutes (`failedPics`, `picFailed`), and its `<img>` is removed so what is under it shows
  - `iconHtml(app, size)` draws a tile with the picture on top, so a failed or missing picture leaves a sensible fallback
- `web.py`, route `/icon`, calls `icons.py`, which:
  - downloads the picture and checks it is a PNG or JPEG
  - limits its size (`MAX_BYTES`, 8 MB)
  - shrinks it and caches it on disk (`CAP`, 80 MB)
  - remembers misses for a while (`AGAIN_MISSING`, `AGAIN_LOST`, `AGAIN_BUSY`)

## What to build

### 1. Read the icon from the source

- In `read_source()` / `parse_source()`, read the source's icon: `iconURL`, else `META.repoIcon`, through `_text()`. Only an `https` URL counts; anything else is `""`.
- Keep it with what the source gave (the `kept` file). Put it where the source rows get it, the way `name` and `identifier` reach the list when `refresh()` ends (the `M1` comment: write into the list as it is when it ends, never a stale copy).
- A kept file written by an older version has no icon. Treat that as `""`, with no migration. The icon appears after the next refresh.
- A later refresh with a new icon replaces the stored URL.
- BariStore's own source keeps `logo.png`.

### 2. Show it in the Sources tab

In `srcIcon(s)`, for a source that is not `own`:

| Source state | Icon shown |
| --- | --- |
| Has an icon URL, and the picture loads | The picture, in the same 30 px rounded square (`.sq`) as the glyph tile |
| Has no icon URL | Today's glyph tile, unchanged |
| The icon fails (404, not a picture, too big, timeout) | Today's glyph tile, with no error toast: it is a picture, not a source error |
| Turned off (`s.off`) | The picture greyed out (greyscale, lower opacity) |
| Source error (`s.error`) | The picture with a small orange warning marker in a corner (the `warn` icon in `core.js`) |

- While the picture loads, show the glyph tile, then fade the picture in as other icons do.
- Turned off wins over error: a source that is turned off is not read.
- The row never changes height or shifts while the picture loads or fails.
- Use the existing `/icon` route at its default size. No new endpoint, timer or setting.
- The source's own page (`kind: 'source'`) is out of scope. If its header uses `srcIcon`, check it still looks right.
- Add no new strings if possible. If the marker needs a label, add it through `t()` and every `lang/*.json`.

## Acceptance criteria

1. Import our Sources: each shows its own icon, and BariStore's own source still shows its logo.
2. A source with neither `iconURL` nor `META.repoIcon` shows the glyph tile as before.
3. A source whose icon is a 404, not an image, an SVG or over the size limit shows the glyph tile, with no console error repeated on every redraw.
4. A source that is turned off shows its picture greyed out, or the grey glyph if it has none. Turning it on restores the colour.
5. A source in error shows its picture with the orange marker, or the orange glyph.
6. After updating from 1.7.2, existing sources show the glyph until refreshed, then their pictures, with no crash.
7. Tests under `tests/test_*.py` cover the parsing: a valid `iconURL`, the `META.repoIcon` fallback, a missing value, a non-string, a non-`https` URL and an old kept file. The page is checked in Chromium: light and dark, Arabic, 390 px and 1180 px.

## Open choices for the owner

- The error state shows an orange marker on the picture. A plain orange tint is the alternative.
- The source's own page could show the icon too. It's left out to keep the PR small.

## Comments

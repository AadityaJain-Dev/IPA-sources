// Source icons (spec "Source icons"): a saved picture from icons/, a Developer Source's cached avatar, or a generated
// tile with the Source's initial.
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { tintOf } from './tint.js';

const SIZE = 256;
const EXTENSIONS = ['png', 'jpg'];
const COLOURS = ['#2f6fde', '#0f8a7e', '#8a4fd0', '#c2410c', '#b83268', '#3f7d20', '#475569', '#9a6700'];
/** Half the stroke width, in the 4 x 6 grid the glyphs are drawn on. */
const PEN = 0.45;

// Each glyph is a list of strokes; each stroke is "x,y x,y ..." on a grid 4 wide and 6 high.
const GLYPHS = {
  A: ['0,6 2,0 4,6', '0.75,3.8 3.25,3.8'],
  B: ['0,0 0,6 3,6 4,5 4,4 3,3 0,3', '3,3 4,2 4,1 3,0 0,0'],
  C: ['4,1 3,0 1,0 0,1 0,5 1,6 3,6 4,5'],
  D: ['0,0 0,6 2.5,6 4,4.5 4,1.5 2.5,0 0,0'],
  E: ['4,0 0,0 0,6 4,6', '0,3 3,3'],
  F: ['4,0 0,0 0,6', '0,3 3,3'],
  G: ['4,1 3,0 1,0 0,1 0,5 1,6 3,6 4,5 4,3 2.5,3'],
  H: ['0,0 0,6', '4,0 4,6', '0,3 4,3'],
  I: ['1,0 3,0', '2,0 2,6', '1,6 3,6'],
  J: ['4,0 4,5 3,6 1,6 0,5'],
  K: ['0,0 0,6', '4,0 0,3.5', '1.3,2.4 4,6'],
  L: ['0,0 0,6 4,6'],
  M: ['0,6 0,0 2,3 4,0 4,6'],
  N: ['0,6 0,0 4,6 4,0'],
  O: ['1,0 3,0 4,1 4,5 3,6 1,6 0,5 0,1 1,0'],
  P: ['0,6 0,0 3,0 4,1 4,2 3,3 0,3'],
  Q: ['1,0 3,0 4,1 4,5 3,6 1,6 0,5 0,1 1,0', '2.5,4.5 4,6'],
  R: ['0,6 0,0 3,0 4,1 4,2 3,3 0,3', '2,3 4,6'],
  S: ['4,1 3,0 1,0 0,1 0,2 1,3 3,3 4,4 4,5 3,6 1,6 0,5'],
  T: ['0,0 4,0', '2,0 2,6'],
  U: ['0,0 0,5 1,6 3,6 4,5 4,0'],
  V: ['0,0 2,6 4,0'],
  W: ['0,0 1,6 2,2 3,6 4,0'],
  X: ['0,0 4,6', '4,0 0,6'],
  Y: ['0,0 2,3 4,0', '2,3 2,6'],
  Z: ['0,0 4,0 0,6 4,6'],
  0: ['1,0 3,0 4,1 4,5 3,6 1,6 0,5 0,1 1,0'],
  1: ['1,1 2,0 2,6', '1,6 3,6'],
  2: ['0,1 1,0 3,0 4,1 4,2 0,6 4,6'],
  3: ['0,0 4,0 2,2.5 3,2.5 4,3.5 4,5 3,6 1,6 0,5'],
  4: ['3,6 3,0 0,4 4,4'],
  5: ['4,0 0,0 0,3 3,3 4,4 4,5 3,6 0,6'],
  6: ['3,0 1,0 0,1 0,5 1,6 3,6 4,5 4,4 3,3 0,3'],
  7: ['0,0 4,0 1.5,6'],
  8: ['1,0 3,0 4,1 4,2 3,3 1,3 0,2 0,1 1,0', '1,3 0,4 0,5 1,6 3,6 4,5 4,4 3,3'],
  9: ['1,6 3,6 4,5 4,1 3,0 1,0 0,1 0,2 1,3 4,3'],
};

/** The file name of a Source's saved picture in `iconsDir`, or undefined. */
export function savedIcon(iconsDir, slug) {
  return EXTENSIONS.map((ext) => `${slug}.${ext}`).find((name) => existsSync(join(iconsDir, name)));
}

/** The first letter or digit of a name that has a glyph ("@ipavault" gives "I"), or null. */
export function initialOf(name) {
  return [...String(name).normalize('NFKD').toUpperCase()].find((c) => Object.hasOwn(GLYPHS, c)) ?? null;
}

function segments(glyph) {
  return (GLYPHS[glyph] ?? []).flatMap((stroke) => {
    const points = stroke.split(' ').map((pair) => pair.split(',').map(Number));
    return points.slice(1).map((end, i) => [...points[i], ...end]);
  });
}

function distance(x, y, [x1, y1, x2, y2]) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x - x1 - t * dx, y - y1 - t * dy);
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

/** A tile's background colour, picked from the slug. White text can be read on each. */
const tileColour = (slug) => COLOURS[crc32(Buffer.from(slug)) % COLOURS.length];

/** A 256 x 256 PNG: the name's initial in white on a colour picked from the slug. */
export function tilePNG(name, slug) {
  const colour = tileColour(slug);
  const background = [1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16));
  const lines = segments(initialOf(name));
  const scale = SIZE * 0.09; // pixels per grid unit: the 6-high glyph fills a bit over half the tile
  const left = SIZE / 2 - 2 * scale;
  const top = SIZE / 2 - 3 * scale;

  const rows = Buffer.alloc(SIZE * (SIZE * 3 + 1)); // every row starts with filter type 0
  for (let y = 0; y < SIZE; y += 1) {
    for (let x = 0; x < SIZE; x += 1) {
      const gx = (x + 0.5 - left) / scale;
      const gy = (y + 0.5 - top) / scale;
      let nearest = Infinity;
      for (const line of lines) nearest = Math.min(nearest, distance(gx, gy, line));
      const ink = Math.max(0, Math.min(1, (PEN - nearest) * scale + 0.5));
      const at = y * (SIZE * 3 + 1) + 1 + x * 3;
      for (let c = 0; c < 3; c += 1) rows[at + c] = Math.round(background[c] + (255 - background[c]) * ink);
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(SIZE, 0);
  header.writeUInt32BE(SIZE, 4);
  header.set([8, 2, 0, 0, 0], 8); // 8-bit RGB, not interlaced
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/**
 * Writes one icon per Source into `<site>/icons/`, replacing what was there: `<iconsDir>/<slug>.png|jpg`
 * when saved, else the file `avatars` holds for the slug, otherwise a tile. Returns a map of slug to
 * { url, path, tint }: the published URL, the path relative to the site root, and six hex digits for the icon's colour
 * (null for a JPEG, which is not decoded).
 */
export function publishIcons(sources, { iconsDir, site, baseURL, avatars = new Map() }) {
  const out = join(site, 'icons');
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const published = new Map();
  for (const [slug, source] of sources) {
    const saved = savedIcon(iconsDir, slug);
    const from = saved ? join(iconsDir, saved) : avatars.get(slug);
    const file = saved ?? `${slug}${from ? extname(from) : '.png'}`;
    if (from) copyFileSync(from, join(out, file));
    else writeFileSync(join(out, file), tilePNG(source.name, slug));
    const path = `icons/${file}`;
    const tint = from ? (extname(file) === '.png' ? tintOf(readFileSync(from)) : null) : tileColour(slug).slice(1);
    published.set(slug, { url: `${baseURL}/${path}`, path, tint });
  }
  return published;
}

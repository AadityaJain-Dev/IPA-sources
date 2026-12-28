import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { publishIcons, tilePNG } from '../src/icons.js';
import { tintOf } from '../src/tint.js';

test('publishIcons gives the tint of a PNG icon and of a tile, and none for a JPEG', () => {
  const root = mkdtempSync(join(tmpdir(), 'icons-'));
  const iconsDir = join(root, 'icons');
  mkdirSync(iconsDir);
  const png = tilePNG('A', 'some-colour');
  writeFileSync(join(iconsDir, 'saved.png'), png);
  writeFileSync(join(iconsDir, 'photo.jpg'), 'not decoded');
  const avatar = join(root, 'avatar.png');
  writeFileSync(avatar, png);
  const sources = new Map(['saved', 'photo', 'avatar', 'tile'].map((slug) => [slug, { slug, name: slug }]));
  const icons = publishIcons(sources, { iconsDir, site: join(root, 'site'), baseURL: 'https://example.com', avatars: new Map([['avatar', avatar]]) });

  assert.match(tintOf(png), /^[0-9a-f]{6}$/);
  assert.equal(icons.get('saved').tint, tintOf(png));
  assert.equal(icons.get('avatar').tint, tintOf(png));
  assert.equal(icons.get('photo').tint, null);
  // A tile's tint is its own background colour: the first pixel of the picture.
  const tile = readFileSync(join(root, 'site', 'icons', 'tile.png'));
  assert.match(icons.get('tile').tint, /^[0-9a-f]{6}$/);
  assert.equal(icons.get('tile').tint, tintOf(tile));
});

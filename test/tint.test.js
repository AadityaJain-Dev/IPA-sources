// The tint colour worked out from an icon (src/tint.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { tintOf } from '../src/tint.js';
import { chunk, header, png, filterRows, standardPNG, cgbiPNG } from './helpers/png-builder.js';

const RED = [220, 20, 30, 255];
const WHITE = [255, 255, 255, 255];
const BLUE = [20, 60, 200, 255];
const CLEAR = [0, 0, 0, 0];

/** An RGBA picture of `size` × `size` pixels; `at(x, y)` gives each one. */
const picture = (size, at, options) => standardPNG(Array.from({ length: size }, (_, y) => Array.from({ length: size }, (_, x) => at(x, y)).flat()), options);
const hex = (rgb) => rgb.map((value) => value.toString(16).padStart(2, '0')).join('');

/** WCAG contrast of white on the colour. */
function contrast(tint) {
  const [r, g, b] = [0, 2, 4].map((at) => {
    const value = parseInt(tint.slice(at, at + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05);
}

test('a red icon gives a red tint', () => {
  assert.equal(tintOf(picture(8, () => RED)), hex(RED.slice(0, 3)));
});

test('a white icon with a blue logo gives blue', () => {
  assert.equal(tintOf(picture(10, (x, y) => (x > 6 && y > 6 ? BLUE : WHITE))), hex(BLUE.slice(0, 3)));
});

test('the most common strong colour wins', () => {
  assert.equal(tintOf(picture(10, (x) => (x < 7 ? BLUE : RED))), hex(BLUE.slice(0, 3)));
});

test('a grey-only icon gives its average, darkened', () => {
  const tint = tintOf(picture(8, (x) => (x % 2 ? [200, 200, 200, 255] : [220, 220, 220, 255])));
  assert.match(tint, /^([0-9a-f]{2})\1\1$/);
  assert.ok(contrast(tint) >= 3 && contrast(tint) < 3.1, `${tint}: ${contrast(tint)}`);
});

test('an icon too dark or too light to have a strong colour takes its average', () => {
  assert.equal(tintOf(picture(4, () => [10, 4, 4, 255])), '0a0404');
});

test('a pale yellow icon is darkened to 3:1 against white', () => {
  const tint = tintOf(picture(8, () => [255, 250, 170, 255]));
  assert.ok(contrast(tint) >= 3 && contrast(tint) < 3.1, `${tint}: ${contrast(tint)}`);
  const [r, g, b] = [0, 2, 4].map((at) => parseInt(tint.slice(at, at + 2), 16));
  assert.ok(r > b && g > b, `still yellow: ${tint}`);
});

test('transparent pixels are skipped, and a transparent icon gives null', () => {
  assert.equal(tintOf(picture(8, (x) => (x ? CLEAR : RED))), hex(RED.slice(0, 3)));
  assert.equal(tintOf(picture(8, () => CLEAR)), null);
});

test('rows are unfiltered, and large icons are sampled', () => {
  const rows = Array.from({ length: 200 }, () => Array.from({ length: 200 }, () => RED).flat());
  assert.equal(tintOf(standardPNG(rows, { filters: rows.map((_, y) => y % 5) })), hex(RED.slice(0, 3)));
});

/** A one-row PNG of any colour type, from the row's packed bytes. */
const raw = ({ width, colorType, bitDepth, bytes, extra = [] }) =>
  png(header({ width, height: 1, colorType, bitDepth }), ...extra, chunk('IDAT', deflateSync(Buffer.from([0, ...bytes]))), chunk('IEND'));

test('every standard colour type and bit depth is read', () => {
  assert.equal(tintOf(raw({ width: 2, colorType: 2, bitDepth: 8, bytes: [220, 20, 30, 220, 20, 30] })), 'dc141e');
  assert.equal(tintOf(raw({ width: 1, colorType: 2, bitDepth: 16, bytes: [220, 1, 20, 2, 30, 3] })), 'dc141e');
  assert.equal(tintOf(raw({ width: 1, colorType: 0, bitDepth: 8, bytes: [64] })), '404040');
  assert.equal(tintOf(raw({ width: 4, colorType: 0, bitDepth: 2, bytes: [0b01010101] })), '555555');
  assert.equal(tintOf(raw({ width: 1, colorType: 4, bitDepth: 8, bytes: [64, 255] })), '404040');
  const palette = chunk('PLTE', Buffer.from([0, 255, 0, 220, 20, 30]));
  assert.equal(tintOf(raw({ width: 2, colorType: 3, bitDepth: 4, bytes: [0x11], extra: [palette] })), 'dc141e');
  // The first palette entry is transparent.
  assert.equal(tintOf(raw({ width: 3, colorType: 3, bitDepth: 8, bytes: [0, 0, 1], extra: [palette, chunk('tRNS', Buffer.from([0]))] })), 'dc141e');
  // A tRNS colour is transparent.
  assert.equal(tintOf(raw({ width: 3, colorType: 2, bitDepth: 8, bytes: [0, 255, 0, 0, 255, 0, 220, 20, 30], extra: [chunk('tRNS', Buffer.from([0, 0, 0, 255, 0, 0]))] })), 'dc141e');
});

test('a broken PNG and one that is not decoded give null, never an error', () => {
  const good = picture(4, () => RED);
  const corrupt = Buffer.from(good);
  corrupt[40] ^= 1;
  const palette = chunk('PLTE', Buffer.from([1, 2, 3]));
  const cases = {
    'not a buffer': undefined,
    'not a PNG': Buffer.from('<svg/>'),
    'a bad CRC': corrupt,
    'cut off': good.subarray(0, -5),
    'a CgBI PNG': cgbiPNG([RED]),
    interlaced: png(header({ width: 1, height: 1, interlace: 1 }), chunk('IDAT', deflateSync(Buffer.from([0, ...RED]))), chunk('IEND')),
    'too little data': png(header({ width: 4, height: 4 }), chunk('IDAT', deflateSync(Buffer.from([0]))), chunk('IEND')),
    'data that is not zlib': png(header({ width: 1, height: 1 }), chunk('IDAT', Buffer.from('nope')), chunk('IEND')),
    'an unknown filter': png(header({ width: 1, height: 1 }), chunk('IDAT', deflateSync(Buffer.from([9, ...RED]))), chunk('IEND')),
    'no palette': raw({ width: 1, colorType: 3, bitDepth: 8, bytes: [0] }),
    'an index past the palette': raw({ width: 1, colorType: 3, bitDepth: 8, bytes: [1], extra: [palette] }),
    'too large': png(header({ width: 5000, height: 1 }), chunk('IDAT', deflateSync(filterRows([[0]], 4))), chunk('IEND')),
  };
  for (const [label, data] of Object.entries(cases)) assert.equal(tintOf(data), null, label);
});

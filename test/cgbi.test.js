import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync, deflateSync } from 'node:zlib';
import { toStandardPNG } from '../src/cgbi.js';
import {
  SIGNATURE, cgbiPNG, chunk, chunksOf, decodeRows, filterRows, header, png, standardPNG,
} from './helpers/png-builder.js';

// 2x2, stored as premultiplied BGRA: opaque red, half-transparent orange, fully transparent, opaque blue-green.
const STORED = [
  [0, 0, 255, 255, 0, 64, 128, 128],
  [0, 0, 0, 0, 30, 20, 10, 255],
];
const EXPECTED = [
  [255, 0, 0, 255, 255, 128, 0, 128],
  [0, 0, 0, 0, 10, 20, 30, 255],
];

test('a CgBI PNG becomes a standard PNG with RGBA, straight alpha and good CRCs', () => {
  const out = toStandardPNG(cgbiPNG(STORED));
  assert.deepEqual(out.subarray(0, 8), SIGNATURE);
  const chunks = chunksOf(out);
  assert.deepEqual(chunks.map((entry) => entry.type), ['IHDR', 'IDAT', 'IEND']);
  assert.ok(chunks.every((entry) => entry.crcOk));
  assert.equal(chunks[1].data[0], 0x78, 'IDAT starts with a zlib header');
  assert.deepEqual(decodeRows(out), EXPECTED);
});

test('a standard PNG is returned as is', () => {
  const input = standardPNG(EXPECTED);
  assert.equal(toStandardPNG(input), input);
});

test('every filter type is undone', () => {
  // Opaque pixels, so only the channel order changes.
  const rows = [0, 1, 2, 3, 4, 4, 3].map((_, y) =>
    [0, 1, 2].flatMap((x) => [(y * 37 + x * 11) & 0xff, (y * 5 + x * 91) & 0xff, (y * 201 + x) & 0xff, 255]));
  const out = toStandardPNG(cgbiPNG(rows, { filters: [0, 1, 2, 3, 4, 4, 3] }));
  const expected = rows.map((row) => row.map((value, i) => row[[i + 2, i, i - 2, i][i % 4]]));
  assert.deepEqual(decodeRows(out), expected);
});

test('an RGB CgBI PNG has its channels swapped', () => {
  const out = toStandardPNG(cgbiPNG([[1, 2, 3, 4, 5, 6]], { colorType: 2, filters: [1] }));
  assert.deepEqual(decodeRows(out), [[3, 2, 1, 6, 5, 4]]);
});

test('a colour value above the alpha value is clamped', () => {
  const out = toStandardPNG(cgbiPNG([[200, 200, 200, 100]]));
  assert.deepEqual(decodeRows(out), [[255, 255, 255, 100]]);
});

test('split IDAT chunks are joined, colour chunks are kept and Apple\'s chunks are dropped', () => {
  const before = [chunk('sRGB', Buffer.from([0])), chunk('iDOT', Buffer.alloc(28))];
  const out = toStandardPNG(cgbiPNG(STORED, { before, idatParts: 3 }));
  assert.deepEqual(chunksOf(out).map((entry) => entry.type), ['IHDR', 'sRGB', 'IDAT', 'IEND']);
  assert.deepEqual(decodeRows(out), EXPECTED);
});

test('a truncated file gives null, wherever it is cut', () => {
  for (const input of [cgbiPNG(STORED), standardPNG(EXPECTED)]) {
    for (let length = 0; length < input.length; length += 1) {
      assert.equal(toStandardPNG(input.subarray(0, length)), null, `cut at ${length}`);
    }
  }
});

test('an oversized header gives null', () => {
  for (const size of [{ width: 1025, height: 2 }, { width: 2, height: 1025 }, { width: 0xffffffff, height: 0xffffffff }]) {
    for (const cgbi of [true, false]) {
      const input = png(
        ...(cgbi ? [chunk('CgBI', Buffer.alloc(4))] : []),
        header(size),
        chunk('IDAT', deflateRawSync(Buffer.alloc(9))),
        chunk('IEND'),
      );
      assert.equal(toStandardPNG(input), null);
    }
  }
});

test('the largest allowed side is accepted', () => {
  const row = new Array(1024 * 4).fill(0);
  assert.ok(toStandardPNG(cgbiPNG([row])));
});

test('a file over the size cap gives null', () => {
  const big = chunk('tEXt', Buffer.alloc(4 * 1024 * 1024));
  const input = png(header({ width: 1, height: 1 }), big, chunk('IDAT', deflateSync(Buffer.alloc(5))), chunk('IEND'));
  assert.equal(toStandardPNG(input), null);
});

test('broken or unsupported files give null', () => {
  const ihdr = header({ width: 2, height: 2 });
  const idat = chunk('IDAT', deflateRawSync(filterRows(STORED, 4)));
  const iend = chunk('IEND');
  const cgbi = chunk('CgBI', Buffer.alloc(4));
  const badCRC = cgbiPNG(STORED);
  badCRC[badCRC.length - 20] ^= 1;
  const longChunk = cgbiPNG(STORED);
  longChunk.writeUInt32BE(0xfffffff0, 8);
  const with_ = (options) => png(cgbi, header({ width: 2, height: 2, ...options }), idat, iend);
  const cases = {
    'not a PNG': Buffer.from('<html>not found</html>'),
    'empty': Buffer.alloc(0),
    'bad CRC': badCRC,
    'chunk longer than the file': longChunk,
    'bytes after IEND': Buffer.concat([cgbiPNG(STORED), Buffer.from([0])]),
    'no IHDR': png(cgbi, idat, iend),
    'two IHDR': png(cgbi, ihdr, ihdr, idat, iend),
    'two CgBI': png(cgbi, cgbi, ihdr, idat, iend),
    'CgBI after IHDR': png(ihdr, cgbi, idat, iend),
    'short IHDR': png(cgbi, chunk('IHDR', Buffer.alloc(12)), idat, iend),
    'no IDAT': png(cgbi, ihdr, iend),
    'no IEND': png(cgbi, ihdr, idat),
    'IEND with data': png(cgbi, ihdr, idat, chunk('IEND', Buffer.from([1]))),
    'split IDAT run': png(cgbi, ihdr, idat, chunk('sRGB', Buffer.from([0])), idat, iend),
    'unknown critical chunk': png(cgbi, ihdr, chunk('ABCD'), idat, iend),
    'bad chunk type': png(cgbi, ihdr, chunk('ab 1'), idat, iend),
    'zero width': with_({ width: 0 }),
    'interlaced': with_({ interlace: 1 }),
    'bad compression method': with_({ compression: 1 }),
    'bad filter method': with_({ filter: 1 }),
    '16 bits': with_({ bitDepth: 16 }),
    'palette': with_({ colorType: 3 }),
    'greyscale': with_({ colorType: 0 }),
    'bad colour type': with_({ colorType: 7 }),
    'transparent colour': cgbiPNG([[1, 2, 3]], { colorType: 2, before: [chunk('tRNS', Buffer.alloc(6))] }),
    'bad filter type': cgbiPNG(STORED, { filters: [5] }),
    'too little pixel data': cgbiPNG(STORED, { raw: Buffer.alloc(17) }),
    'too much pixel data': cgbiPNG(STORED, { raw: Buffer.alloc(19) }),
    'data that inflates far past the header': cgbiPNG(STORED, { raw: Buffer.alloc(50 * 1024 * 1024) }),
    'data that is not deflate': png(cgbi, ihdr, chunk('IDAT', Buffer.alloc(20, 0xff)), iend),
  };
  for (const [name, input] of Object.entries(cases)) assert.equal(toStandardPNG(input), null, name);
});

test('anything that is not a buffer gives null', () => {
  for (const input of [null, undefined, 'PNG', 42, {}]) assert.equal(toStandardPNG(input), null);
});

test('no single changed byte makes it throw', () => {
  const input = cgbiPNG(STORED);
  for (let at = 0; at < input.length; at += 1) {
    for (const value of [0, 1, 0x7f, 0xff]) {
      const changed = Buffer.from(input);
      changed[at] = value;
      assert.doesNotThrow(() => toStandardPNG(changed), `byte ${at} = ${value}`);
    }
  }
});

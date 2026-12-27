// Hostile plists. An Info.plist is third-party data and the daily run parses every one, so a file must either parse
// or be refused at once: never hang, never run out of memory.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { parsePlist, PlistError } from '../src/plist.js';
import { arrayObject, buildBplist, dataObject, dictObject, marker, stringObject } from './helpers/bplist-builder.js';

/** Generous: each of these takes milliseconds when the limits work, and seconds or forever when they do not. */
const FAST_MS = 1000;

function timed(run) {
  const start = performance.now();
  try {
    return run();
  } finally {
    const ms = performance.now() - start;
    assert.ok(ms < FAST_MS, `took ${Math.round(ms)} ms`);
  }
}

const refused = (buffer) => timed(() => assert.throws(() => parsePlist(buffer), PlistError));

/** `levels` containers, each referring `width` times to the next one, then one string. */
const shared = (levels, width, container) =>
  buildBplist([
    ...Array.from({ length: levels }, (_, i) => container(Array(width).fill(i + 1), i + 1)),
    stringObject('x'),
  ]);

test('refuses arrays that reference the same object over and over, nested', () => {
  refused(shared(6, 14, (refs) => arrayObject(refs)));
});

test('refuses dicts that reference the same object over and over, nested', () => {
  // The keys are the strings at the end: distinct, so that every value stays in the result.
  const levels = 6;
  const width = 14;
  const firstKey = levels + 1;
  const keys = Array.from({ length: width }, (_, i) => firstKey + i);
  refused(buildBplist([
    ...Array.from({ length: levels }, (_, i) => dictObject(keys, Array(width).fill(i + 1))),
    stringObject('x'),
    ...keys.map((_, i) => stringObject(`k${i}`)),
  ]));
});

test('refuses one large string or data referenced many times', () => {
  const refs = Array(3000).fill(1);
  refused(buildBplist([arrayObject(refs), stringObject('x'.repeat(100_000))]));
  refused(buildBplist([arrayObject(refs), stringObject('é'.repeat(100_000))]));
  refused(buildBplist([arrayObject(refs), dataObject(Buffer.alloc(100_000))]));
});

test('refuses an object that references itself or an ancestor', () => {
  refused(buildBplist([arrayObject([0])]));
  refused(buildBplist([arrayObject([1]), arrayObject([2]), arrayObject([0])]));
  refused(buildBplist([dictObject([1], [0]), stringObject('k')]));
  refused(buildBplist([dictObject([0], [1]), stringObject('v')]));
});

const chain = (depth) =>
  buildBplist(
    [...Array.from({ length: depth }, (_, i) => arrayObject([i + 1], 4)), stringObject('x')],
    { refSize: 4 },
  );
const nestedXml = (depth, open = '<array>', close = '</array>') =>
  Buffer.from(`<plist version="1.0">${open.repeat(depth)}${close.repeat(depth)}</plist>`);

test('refuses very deep nesting, binary and XML', () => {
  for (const depth of [200, 100_000]) {
    refused(chain(depth));
    refused(nestedXml(depth));
    refused(nestedXml(depth, '<dict><key>k</key>', '</dict>'));
  }
  refused(Buffer.from('<plist>'.repeat(10_000)));
});

test('refuses a length or a count that the file cannot hold, before allocating for it', () => {
  for (const high of [0x4, 0x5, 0x6, 0xa, 0xd]) {
    refused(buildBplist([marker(high, 0x7fffffff)]));
  }
  // Nested arrays that each claim millions of members: the claim alone must not allocate.
  const padding = Buffer.alloc(4_000_000);
  const claims = Array.from({ length: 30 }, (_, i) => Buffer.concat([marker(0xa, 3_000_000), Buffer.from([i + 1])]));
  refused(buildBplist([...claims, stringObject('x'), padding]));
});

test('refuses a binary dictionary key that is not a string', () => {
  refused(buildBplist([dictObject([1], [2]), arrayObject([2]), stringObject('v')]));
});

test('refuses a trailer that points outside the file', () => {
  const valid = buildBplist([arrayObject([1]), stringObject('x')]);
  const trailer = valid.length - 32;
  for (const offset of [8, 16, 24]) {
    const broken = Buffer.from(valid);
    broken.writeBigUInt64BE(0xffffffffffffffffn, trailer + offset);
    refused(broken);
  }
  for (const offset of [6, 7]) {
    const broken = Buffer.from(valid);
    broken[trailer + offset] = 255;
    refused(broken);
  }
});

test('refuses an XML plist with more values than any real one', () => {
  refused(Buffer.from(`<plist><array>${'<true/>'.repeat(200_000)}</array></plist>`));
});

test('reads XML in one pass, whatever is left unclosed', () => {
  for (const piece of ['<a', '<?', '<!--', '<!DOCTYPE', '<!doctype']) {
    refused(Buffer.from(`<plist><array>${piece.repeat(100_000)}`));
  }
  refused(Buffer.from(`<plist><${'a'.repeat(200_000)}`));
});

test('refuses an integer longer than any real one', () => {
  refused(Buffer.from(`<plist><integer>${'9'.repeat(1_000_000)}</integer></plist>`));
});

test('refuses a file over the size cap', () => {
  refused(Buffer.from(`<plist><string>${'x'.repeat(9 * 1024 * 1024)}</string></plist>`));
  refused(buildBplist([stringObject('x'.repeat(9 * 1024 * 1024))]));
});

test('still reads a plist far bigger and deeper than a real Info.plist', () => {
  // Real binary plists share objects: every dict here uses the same key and value.
  const dicts = 5000;
  const shape = buildBplist(
    [
      arrayObject(Array(dicts).fill(1), 2),
      dictObject([2], [3], 2),
      stringObject('CFBundleTypeRole'),
      stringObject('Viewer'),
    ],
    { refSize: 2 },
  );
  assert.equal(timed(() => parsePlist(shape)).length, dicts);
  assert.equal(JSON.stringify(timed(() => parsePlist(chain(30)))), `${'['.repeat(30)}"x"${']'.repeat(30)}`);
  assert.equal(JSON.stringify(parsePlist(nestedXml(30))), '['.repeat(30) + ']'.repeat(30));
});

test('keeps the XML reading it had for declarations, comments and attributes', () => {
  const value = parsePlist(Buffer.from(
    '<?xml version="1.0"?><!DOCTYPE plist><plist version="1.0"><!-- <string>no</string> --><array ><string a="b">1 > 0</string><true /></array></plist>',
  ));
  assert.deepEqual(value, ['1 > 0', true]);
});

test('never quotes the file in an error', () => {
  const secret = 'someone@example.com';
  const number = '987654321987';
  const xml = (body) => Buffer.from(`<plist>${body}</plist>`);
  const hostile = [
    xml(`<integer>${secret}</integer>`),
    xml(`<dict><key>${secret}</key></dict>`),
    xml(`<dict><key>a</key><string>&#${number};</string></dict>`),
    xml('<someoneexample/>'),
    buildBplist([Buffer.from([0x70])]),
  ];
  for (const buffer of hostile) {
    assert.throws(
      () => parsePlist(buffer),
      (error) => error instanceof PlistError && !/someone|987654|0x70/.test(error.message),
    );
  }
});

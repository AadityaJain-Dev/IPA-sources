import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseStringsFile, MAX_STRINGS_BYTES, MAX_ENTRIES } from '../src/strings-file.js';
import { encodeBplist } from './helpers/bplist-builder.js';

// Modelled on a tweak's en.lproj/Localizable.strings.
const source = `/* Player */
"BACKGROUND_PLAYBACK" = "Background playback";
// a line comment, with "quotes" and a ; in it
"HIDE_SHORTS" = "Hide Shorts";

"DOWNLOAD_VIDEOS"="Download videos 📥"; /* a comment
over two lines */
`;

const expected = [
  ['BACKGROUND_PLAYBACK', 'Background playback'],
  ['HIDE_SHORTS', 'Hide Shorts'],
  ['DOWNLOAD_VIDEOS', 'Download videos 📥'],
];

const utf16le = (text) => Buffer.from(text, 'utf16le');
const utf16be = (text) => Buffer.from(text, 'utf16le').swap16();

const encodings = {
  'UTF-8': Buffer.from(source),
  'UTF-8 with a BOM': Buffer.from(`\ufeff${source}`),
  'UTF-16 LE': utf16le(source),
  'UTF-16 LE with a BOM': utf16le(`\ufeff${source}`),
  'UTF-16 BE': utf16be(source),
  'UTF-16 BE with a BOM': utf16be(`\ufeff${source}`),
};

for (const [name, buffer] of Object.entries(encodings)) {
  test(`reads ${name} in the file's order`, () => {
    const before = Buffer.from(buffer);
    assert.deepEqual([...parseStringsFile(buffer)], expected);
    assert.deepEqual(buffer, before, 'the input is not changed');
  });
}

const parse = (text) => [...parseStringsFile(Buffer.from(text))];

test('reads escapes', () => {
  assert.deepEqual(parse(String.raw`"a \"b\"" = "line\nnext\ttab \\ \'x\' \U00e9\u00E9 \101 \Ud83d\Ude00 \q";`), [
    ['a "b"', "line\nnext\ttab \\ 'x' éé A 😀 q"],
  ]);
});

test('keeps comment marks inside a quoted string', () => {
  assert.deepEqual(parse('"url" = "https://example.com/*x*/"; "b" = "c";'), [
    ['url', 'https://example.com/*x*/'],
    ['b', 'c'],
  ]);
});

test('reads unquoted words, a key on its own and a wrapping dictionary', () => {
  assert.deepEqual(parse('{ CFBundleName = YTLite; "Hide ads"; }'), [
    ['CFBundleName', 'YTLite'],
    ['Hide ads', 'Hide ads'],
  ]);
});

test('takes the last value of a repeated key', () => {
  assert.deepEqual(parse('"a" = "one"; "b" = "two"; "a" = "three";'), [['a', 'three'], ['b', 'two']]);
});

test('reads binary and XML plist strings files', () => {
  const values = { BACKGROUND_PLAYBACK: 'Background playback', HIDE_SHORTS: 'Hide Shorts', count: 2 };
  const pairs = [['BACKGROUND_PLAYBACK', 'Background playback'], ['HIDE_SHORTS', 'Hide Shorts']];
  assert.deepEqual([...parseStringsFile(encodeBplist(values))], pairs);

  const xml = `<?xml version="1.0" encoding="UTF-16"?>
<plist version="1.0"><dict>
<key>BACKGROUND_PLAYBACK</key><string>Background playback</string>
<key>HIDE_SHORTS</key><string>Hide Shorts</string>
<key>count</key><integer>2</integer>
</dict></plist>`;
  assert.deepEqual([...parseStringsFile(Buffer.from(xml))], pairs);
  assert.deepEqual([...parseStringsFile(utf16le(`\ufeff${xml}`))], pairs);
});

test('gives nothing for bad input, without throwing', () => {
  const bad = [
    undefined,
    null,
    'text',
    Buffer.alloc(0),
    Buffer.from([0]),
    Buffer.from([0xff, 0xfe, 0x22]),
    Buffer.from('bplist00 and then nothing'),
    Buffer.from('<plist><dict><key>a</key>'),
    Buffer.from('<html></html>'),
    encodeBplist(['not', 'a', 'dictionary']),
    Buffer.from('"never closed'),
    Buffer.from('/* never closed "a" = "b";'),
    Buffer.from('= ; { ( , ) } ; ='),
  ];
  for (const buffer of bad) assert.equal(parseStringsFile(buffer).size, 0, String(buffer));
});

test('keeps what it read before a broken part', () => {
  assert.deepEqual(parse('"a" = "b"; ??? "c" = ; "d" = "e" "f" = "g"; "h" = "never closed'), [
    ['a', 'b'],
    ['d', 'e'],
    ['f', 'g'],
  ]);
});

test('reads a long unclosed string full of quotes quickly', () => {
  const text = `"${'\\"'.repeat(200_000)}`;
  const started = Date.now();
  assert.equal(parseStringsFile(Buffer.from(text)).size, 0);
  assert.ok(Date.now() - started < 2000);
});

test('gives nothing for an oversized file', () => {
  const pair = '"a" = "b";';
  const full = Buffer.from(pair + ' '.repeat(MAX_STRINGS_BYTES - pair.length));
  assert.equal(parseStringsFile(full).size, 1);
  assert.equal(parseStringsFile(Buffer.concat([full, Buffer.from(' ')])).size, 0);
});

test('caps the number of entries and drops over-long ones', () => {
  const many = Array.from({ length: MAX_ENTRIES + 10 }, (_, i) => `"k${i}" = "v";`).join('\n');
  assert.equal(parseStringsFile(Buffer.from(many)).size, MAX_ENTRIES);

  const long = 'x'.repeat(1001);
  assert.deepEqual(parse(`"${long}" = "a"; "b" = "${long}"; "c" = "d";`), [['c', 'd']]);
});

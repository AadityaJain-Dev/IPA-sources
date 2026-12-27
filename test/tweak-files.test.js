// The Tweak files pass (src/tweak-files.js): each distinct tweak dylib is read once, and only what passes the filter
// is kept from inside it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { crc32 } from 'node:zlib';
import { validateConfig } from '../src/config.js';
import { runPasses } from '../src/passes.js';
import { readPassStore } from '../src/pass-store.js';
import { createIpaReader } from '../src/ipa-reader.js';
import { describeFileList } from '../src/ipa-contents.js';
import { PASSES } from '../src/pipeline.js';
import { STATE_FILES } from '../src/state-files.js';
import { tweakFilesPass, interestingStrings, MAX_BYTES } from '../src/tweak-files.js';
import { fakeFetch, fakeClock } from './helpers/fake-host.js';
import { buildZip } from './helpers/zip-builder.js';
import { buildMachO, buildFat, dylib, LC, CPU } from './helpers/macho-builder.js';

const config = validateConfig({
  aggregateURL: 'https://fastsign.dev/repo.json',
  baseURL: 'https://example.github.io/x',
  identifierPrefix: 'io.github.example.x',
  ipaReads: { concurrency: { default: 2 }, delayMs: 0, timeoutMs: 1000, maxTries: 3 },
});
const url = (n) => `https://files.example.com/App${n}.ipa`;
const cstrings = (...values) => Buffer.from(values.map((value) => `${value}\0`).join(''));
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const keyOf = (bytes) => `${crc32(bytes)}:${bytes.length}`;

/** A tweak dylib: its install name, what it loads and the strings in it. */
const tweak = ({ installName = '@rpath/Tweak.dylib', loads = [], strings = [] } = {}) =>
  Buffer.concat([buildMachO([dylib(installName, LC.idDylib), ...loads.map((name) => dylib(name))]), cstrings(...strings)]);

/** `ipas`: { url: { path inside the app folder: bytes } }. Reads them as the daily run would and runs the pass. */
async function run(ipas) {
  const files = Object.fromEntries(Object.entries(ipas).map(([u, inside]) => [u, buildZip([
    { name: 'Payload/App.app/Info.plist', data: 'x' },
    ...Object.entries(inside).map(([path, data]) => ({ name: `Payload/App.app/${path}`, data })),
  ])]));
  const fetch = fakeFetch(files);
  const clock = fakeClock();
  const readIpa = createIpaReader({ fetch, now: clock.now });
  const builds = [];
  for (const u of Object.keys(ipas)) builds.push({ url: u, facts: { tweakFiles: describeFileList((await readIpa.open(u)).entries).tweakFiles } });
  fetch.requests.length = 0;
  const stateDir = mkdtempSync(join(tmpdir(), 'tweak-files-'));
  const logged = [];
  const result = await runPasses([tweakFilesPass], { builds, stateDir, config, readIpa, clock, log: (message) => logged.push(message) });
  const path = join(stateDir, 'tweak-files.jsonl');
  return { summary: result.passes[0], records: readPassStore(path), text: () => readFileSync(path, 'utf8'), requests: fetch.requests, logged, result };
}

test('keys: one per place of every tweak dylib, by CRC32 and size, with every name the file is seen under', () => {
  const file = (path, crc, size) => ({ path, crc32: crc, size });
  const items = tweakFilesPass.keys([
    { url: url(1), facts: { tweakFiles: [file('Frameworks/A.dylib', 7, 10), file('A.bundle/Root.plist', 8, 20), file('A.bundle/en.lproj/A.strings', 9, 30)] } },
    { url: url(2), facts: { tweakFiles: [file('Other.DYLIB', 7, 10), file('Frameworks/Huge.dylib', 1, MAX_BYTES + 1)] } },
    { url: url(3), facts: {} }, // a version 1 record
  ]);
  assert.deepEqual(items.map(({ key, url, path }) => [key, url, path]), [['7:10', url(1), 'Frameworks/A.dylib'], ['7:10', url(2), 'Other.DYLIB']]);
  for (const item of items) assert.deepEqual(item.names, ['A.dylib', 'Other.DYLIB']);
});

test('a dylib that many IPAs hold is read once, and its record says what it says about itself', async () => {
  const bytes = tweak({ installName: '@rpath/YouPiP.dylib', loads: ['@rpath/CydiaSubstrate.framework/CydiaSubstrate', '/usr/lib/libobjc.A.dylib'], strings: ['https://github.com/PoomSmart/YouPiP', 'YouPiP version 1.8.0'] });
  const { summary, records, requests } = await run({
    [url(1)]: { 'Frameworks/YouPiP.dylib': bytes },
    [url(2)]: { 'Frameworks/youpip-copy.dylib': bytes },
  });
  assert.deepEqual([summary.name, summary.keys, summary.total, summary.ok], ['tweakFiles', 1, 1, 1]);
  assert.equal(requests.filter((r) => r.method === 'HEAD').length, 1, 'only one of the two IPAs is opened');
  const record = records.get(keyOf(bytes));
  assert.deepEqual(record, {
    key: keyOf(bytes),
    status: 'ok',
    checkedAt: record.checkedAt,
    sha256: sha256(bytes),
    names: ['YouPiP.dylib', 'youpip-copy.dylib'],
    installName: '@rpath/YouPiP.dylib',
    loads: ['@rpath/CydiaSubstrate.framework/CydiaSubstrate'],
    strings: ['https://github.com/PoomSmart/YouPiP', 'YouPiP version 1.8.0'],
  });
  assert.ok(record.checkedAt);
});

test('an install name or load path with a home path keeps only its last part', async () => {
  const bytes = tweak({
    installName: '/Users/janedoe/theos/.theos/obj/Tweak.dylib',
    loads: ['/Users/janedoe/lib/Helper.dylib', '/opt/x/Helper.dylib', '/home/jane/build/Other.dylib', '~/dev/Third.dylib', 'C:\\Users\\jane\\Fourth.dylib', 'Helper.dylib'],
  });
  const { records, text } = await run({ [url(1)]: { 'Frameworks/Tweak.dylib': bytes } });
  const record = records.get(keyOf(bytes));
  assert.equal(record.installName, 'Tweak.dylib');
  assert.deepEqual(record.loads, ['Helper.dylib', '/opt/x/Helper.dylib', 'Other.dylib', 'Third.dylib', 'Fourth.dylib']);
  assert.doesNotMatch(text(), /janedoe|jane/i);
});

test('strings: https URLs, and short strings with the file\'s name or a version number, each once', () => {
  const found = interestingStrings(cstrings(
    'Some text that says nothing',
    'https://example.com/tweak',
    'see https://example.com/docs for more',
    'https://example.com/tweak',
    'http://example.com/plain',
    'YTLite settings',
    'ytlite settings',
    'YTLite settings',
    'v5.2.1',
    'Version 3.0.',
    'iOS %@ and 0.000000',
    `YTLite ${'x'.repeat(200)}`,
    `https://example.com/${'x'.repeat(300)}`,
  ), ['YTLite.dylib']);
  assert.deepEqual(found, ['https://example.com/tweak', 'https://example.com/docs', 'YTLite settings', 'ytlite settings', 'v5.2.1', 'Version 3.0.']);
});

test('strings: a version at the end of the file name is not part of the name', () => {
  assert.deepEqual(interestingStrings(cstrings('NXTikTok loaded'), ['NXTikTok-1.0.dylib']), ['NXTikTok loaded']);
});

test('strings: home paths and email addresses are dropped', () => {
  const found = interestingStrings(cstrings(
    '/Users/janedoe/Tweak/Tweak.xm',
    'Tweak built at /Users/janedoe/x 1.0',
    'Tweak /home/jane/project',
    'Tweak C:\\Users\\jane\\src',
    'Tweak ~/dev/Tweak',
    'https://example.com/~jane/Tweak',
    'Tweak by jane.doe@example.com',
    'mailto:jane@example.co.uk Tweak 1.0',
    'https://example.com/donate?email=jane%40example.com',
    'https://jane@example.com/x',
    'file:///Users/janedoe/https://example.com/',
    'https://example.com/home/',
    'Tweak@2x.png',
  ), ['Tweak.dylib']);
  assert.deepEqual(found, ['https://example.com/home/', 'Tweak@2x.png']);
});

test('strings: each kind is capped, so none crowds out another', () => {
  const many = (make) => Array.from({ length: 100 }, (_, i) => make(i));
  const found = interestingStrings(cstrings(
    ...many((i) => `https://example.com/${i}`),
    ...many((i) => `Tweak option ${i}`),
    ...many((i) => `version 1.${i}`),
  ), ['Tweak.dylib']);
  assert.deepEqual([found.filter((s) => s.startsWith('https')).length, found.filter((s) => s.startsWith('Tweak')).length, found.filter((s) => s.startsWith('version')).length], [20, 20, 20]);
});

// The bytes are a third party's: a pattern that backtracks would stall the whole run on one file.
test('strings: a very long run is gone through once', { timeout: 10_000 }, () => {
  const long = (text) => text.repeat(500_000);
  const started = Date.now();
  interestingStrings(cstrings(long('a'), `${long('a')}@`, long('a@'), long('1.'), long('~a'), long('a.')), ['Tweak.dylib']);
  assert.ok(Date.now() - started < 5000);
});

test('strings: a name too short to mean anything matches nothing', () => {
  assert.deepEqual(interestingStrings(cstrings('a bare sentence'), ['a.dylib']), []);
});

test('a fat dylib is read whole, from its arm64 slice', async () => {
  const slice = buildMachO([dylib('@rpath/Fat.dylib', LC.idDylib)]);
  const bytes = buildFat([{ cpu: CPU.arm, data: Buffer.alloc(2 * 1024 * 1024) }, { cpu: CPU.arm64, data: slice }]);
  const { records } = await run({ [url(1)]: { 'Frameworks/Fat.dylib': bytes } });
  assert.equal(records.get(keyOf(bytes)).installName, '@rpath/Fat.dylib');
});

test('a file that is not Mach-O is recorded as such, with no strings, and not read again', async () => {
  const bytes = Buffer.from('#!/bin/sh\nhttps://example.com/1.0\n');
  const { summary, records } = await run({ [url(1)]: { 'Frameworks/Fake.dylib': bytes } });
  assert.equal(summary.ok, 1);
  const record = records.get(keyOf(bytes));
  assert.deepEqual(record, { key: keyOf(bytes), status: 'ok', checkedAt: record.checkedAt, sha256: sha256(bytes), names: ['Fake.dylib'], unread: 'not a Mach-O file' });
});

test('a file that is not the one the file list described is a failure, not a record for that key', async () => {
  await assert.rejects(
    tweakFilesPass.read({ key: '1:5', path: 'A.dylib', names: ['A.dylib'] }, { readFile: async () => Buffer.from('other') }),
    /not the one/,
  );
});

test('the strings never reach a log or the pass summary', async () => {
  const { logged, result } = await run({ [url(1)]: { 'Frameworks/Tweak.dylib': tweak({ strings: ['https://secret.example.com/x'] }) } });
  assert.doesNotMatch(JSON.stringify([logged, result]), /secret\.example/);
});

test('the pass and its store are registered', () => {
  assert.ok(PASSES.includes(tweakFilesPass));
  assert.ok(STATE_FILES.some((row) => row.path === tweakFilesPass.store && row.rule === 'newer'));
});

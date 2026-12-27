// The throwaway measuring script for ipa-reread 02 (scripts/sample-ipa-contents.js). Not part of the pipeline.
import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import {
  pickSample,
  listEntries,
  analyseFileList,
  iconFilesFrom,
  iconFacts,
  inflatePrefix,
  readMachO,
  compressedBytesForHeaders,
  createPoliteClient,
  readSample,
  renderReport,
} from '../scripts/sample-ipa-contents.js';
import { parseCentralDirectory, findCentralDirectory } from '../src/zip.js';
import { buildZip } from './helpers/zip-builder.js';
import { encodeBplist } from './helpers/bplist-builder.js';
import { fakeFetch, fakeClock } from './helpers/fake-host.js';

const APP = 'Payload/App.app/';

function centralOf(zip) {
  const { offset, size } = findCentralDirectory(zip, zip.length);
  return zip.subarray(offset, offset + size);
}

// ---- Choosing the sample -----------------------------------------------------

function population() {
  const list = [];
  const add = (group, count, tweaked) => {
    for (let i = 0; i < count; i += 1) list.push({ url: `https://h/${group}/${tweaked ? 't' : 'p'}${i}`, group, tweaked });
  };
  add('big', 900, true);
  add('big', 100, false);
  add('small', 4, true);
  add('small', 40, false);
  add('plain-only', 10, false);
  return list;
}

test('pickSample covers every group and kind, weights tweaked builds up and is repeatable', () => {
  const sample = pickSample(population(), { size: 20, tweakedShare: 0.75, seed: 1 });
  assert.equal(sample.reduce((n, cell) => n + cell.take, 0), 20);
  assert.equal(sample.length, 5);
  assert.ok(sample.every((cell) => cell.take >= 1 && cell.take <= cell.population));
  const tweaked = sample.filter((cell) => cell.tweaked).reduce((n, cell) => n + cell.take, 0);
  assert.ok(tweaked > 10, `tweaked builds are ${tweaked} of 20`);
  assert.equal(sample.find((cell) => cell.group === 'small' && cell.tweaked).population, 4);
  assert.deepEqual(pickSample(population(), { size: 20, tweakedShare: 0.75, seed: 1 }), sample);
  // Every cell lists all its members in a shuffled order, so a failed read can take the next one.
  assert.equal(sample.find((cell) => cell.group === 'big' && !cell.tweaked).order.length, 100);
});

test('pickSample never takes more than a cell holds', () => {
  const tiny = [{ url: 'a', group: 'g', tweaked: true }, { url: 'b', group: 'g', tweaked: false }];
  const sample = pickSample(tiny, { size: 50, tweakedShare: 0.75, seed: 1 });
  assert.equal(sample.reduce((n, cell) => n + cell.take, 0), 2);
});

// ---- The file list -------------------------------------------------------------

test('listEntries keeps each file CRC32 and DOS time, which parseCentralDirectory drops', () => {
  const zip = buildZip([{ name: `${APP}Frameworks/a.dylib`, data: 'library' }, { name: `${APP}Info.plist`, data: 'x' }]);
  const entries = listEntries(centralOf(zip));
  assert.equal(entries.length, 2);
  assert.equal(entries[0].name, `${APP}Frameworks/a.dylib`);
  assert.equal(entries[0].uncompressedSize, 7);
  assert.equal(typeof entries[0].crc32, 'number');
  assert.notEqual(entries[0].crc32, entries[1].crc32);
  assert.equal(entries[0].time, 0);
  assert.deepEqual(entries.map((e) => e.name), parseCentralDirectory(centralOf(zip)).map((e) => e.name));
});

const entry = (name, extra = {}) => ({ name, method: 8, compressedSize: 10, uncompressedSize: 20, crc32: 1, time: 0, localHeaderOffset: 0, ...extra });

test('analyseFileList finds frameworks, stray libraries, bundles, tweak files and iTunesMetadata', () => {
  const files = analyseFileList([
    entry(`${APP}Info.plist`),
    entry(`${APP}Assets.car`),
    entry(`${APP}Frameworks/libswiftCore.dylib`),
    entry(`${APP}Frameworks/Tweak.dylib`, { crc32: 7 }),
    entry(`${APP}root.dylib`),
    entry(`${APP}Frameworks/Deep.framework/inner.dylib`),
    entry(`${APP}Frameworks/Deep.framework/Deep`),
    entry(`${APP}Frameworks/FirebaseCore.framework/FirebaseCore`),
    entry(`${APP}Tweak.bundle/Root.plist`, { crc32: 9 }),
    entry(`${APP}Tweak.bundle/Info.plist`),
    entry(`${APP}Tweak.bundle/en.lproj/Root.strings`),
    entry(`${APP}Settings.bundle/Root.plist`),
    entry(`${APP}Frameworks/Deep.framework/Assets.bundle/data.json`),
    entry('iTunesMetadata.plist', { compressedSize: 1234 }),
  ]);
  assert.deepEqual(files.frameworks, ['Deep', 'FirebaseCore']);
  assert.deepEqual(files.strayDylibs, [`${APP}Frameworks/Deep.framework/inner.dylib`.slice(APP.length)]);
  assert.deepEqual(files.bundles, ['Settings', 'Tweak']);
  assert.deepEqual(files.settingsBundles, [{ path: 'Tweak.bundle', english: true, crc32: 9, size: 20, compressedSize: 10 }]);
  assert.deepEqual(
    files.tweakFiles.map((f) => f.path),
    ['Frameworks/Tweak.dylib', 'root.dylib', 'Frameworks/Deep.framework/inner.dylib', 'Tweak.bundle/Root.plist', 'Tweak.bundle/Info.plist', 'Settings.bundle/Root.plist'],
  );
  assert.equal(files.tweakFiles[0].crc32, 7);
  assert.deepEqual(files.iTunesMetadata, { compressedSize: 1234 });
  assert.equal(files.assetsCar, true);
});

test('analyseFileList: no iTunesMetadata below the root, no bundle without Root.plist', () => {
  const files = analyseFileList([entry(`${APP}Info.plist`), entry(`${APP}iTunesMetadata.plist`), entry(`${APP}A.bundle/x.png`)]);
  assert.equal(files.iTunesMetadata, null);
  assert.deepEqual(files.settingsBundles, []);
  assert.deepEqual(files.bundles, ['A']);
  assert.equal(files.assetsCar, false);
});

test('analyseFileList gives the newest file time as a local ISO time', () => {
  // 2026-12-20 13:30:02 as DOS date (high word) and time (low word).
  const dos = ((((2026 - 1980) << 9) | (12 << 5) | 20) * 0x10000) + ((13 << 11) | (30 << 5) | 1);
  const files = analyseFileList([entry(`${APP}Info.plist`, { time: dos }), entry(`${APP}old`, { time: 0 })]);
  assert.equal(files.packedAt, '2026-12-20T13:30:02');
});

// ---- Icons ---------------------------------------------------------------------

test('iconFilesFrom reads the iPhone icon names, falling back to the older keys', () => {
  assert.deepEqual(
    iconFilesFrom({ CFBundleIcons: { CFBundlePrimaryIcon: { CFBundleIconFiles: ['AppIcon60x60'], CFBundleIconName: 'AppIcon' } } }),
    ['AppIcon60x60'],
  );
  assert.deepEqual(iconFilesFrom({ CFBundleIconFiles: ['Icon.png', 'Icon@2x.png'] }), ['Icon.png', 'Icon@2x.png']);
  assert.deepEqual(iconFilesFrom({ CFBundleIconFile: 'Icon' }), ['Icon']);
  assert.deepEqual(iconFilesFrom({ CFBundleIcons: 'junk' }), []);
});

test('iconFacts picks the largest iPhone PNG the names point at', () => {
  const entries = [
    entry(`${APP}AppIcon60x60@2x.png`, { uncompressedSize: 5000 }),
    entry(`${APP}AppIcon60x60@3x.png`, { uncompressedSize: 9000 }),
    entry(`${APP}AppIcon60x60@2x~ipad.png`, { uncompressedSize: 99000 }),
    entry(`${APP}AppIcon60x60Extra.png`, { uncompressedSize: 99000 }),
    entry(`${APP}Other/AppIcon60x60@3x.png`, { uncompressedSize: 99000 }),
    entry(`${APP}Assets.car`),
  ];
  assert.deepEqual(iconFacts(entries, APP, ['AppIcon60x60']), { named: true, largest: { name: 'AppIcon60x60@3x.png', size: 9000 }, assetsCar: true });
  assert.deepEqual(iconFacts(entries, APP, ['Missing']), { named: true, largest: null, assetsCar: true });
  assert.deepEqual(iconFacts([entry(`${APP}x`)], APP, []), { named: false, largest: null, assetsCar: false });
  assert.equal(iconFacts(entries, APP, ['AppIcon60x60@2x.png']).largest.size, 5000);
});

// ---- The main program ------------------------------------------------------------

/** A tiny 64-bit arm64 Mach-O: header plus the given load commands. */
function thinMachO(commands, { cputype = 0x0100000c } = {}) {
  const header = Buffer.alloc(32);
  header.writeUInt32LE(0xfeedfacf, 0);
  header.writeUInt32LE(cputype, 4);
  header.writeUInt32LE(commands.length, 16);
  header.writeUInt32LE(commands.reduce((n, c) => n + c.length, 0), 20);
  return Buffer.concat([header, ...commands]);
}

function dylibCommand(cmd, path) {
  const size = Math.ceil((24 + path.length + 1) / 8) * 8;
  const out = Buffer.alloc(size);
  out.writeUInt32LE(cmd, 0);
  out.writeUInt32LE(size, 4);
  out.writeUInt32LE(24, 8);
  out.write(path, 24);
  return out;
}

function words(...values) {
  const out = Buffer.alloc(values.length * 4);
  values.forEach((value, i) => out.writeUInt32LE(value >>> 0, i * 4));
  return out;
}

const commands = [
  dylibCommand(0xc, '/usr/lib/libSystem.B.dylib'),
  dylibCommand(0xc, '@rpath/Tweak.dylib'),
  dylibCommand(0x80000018, '@rpath/Weak.dylib'),
  dylibCommand(0xc, '@rpath/libswiftCore.dylib'),
  words(0x2c, 24, 0, 0, 1, 0),
  words(0x32, 24, 2, 0x000f0400, 0x00110000, 0),
];

test('readMachO reads loads, encryption and minimum iOS from a thin binary', () => {
  assert.deepEqual(readMachO(thinMachO(commands)), {
    fat: false,
    slices: [],
    sliceOffset: 0,
    headerEnd: thinMachO(commands).length,
    loads: ['@rpath/Tweak.dylib', '@rpath/Weak.dylib'],
    encrypted: true,
    minOS: '15.4',
  });
});

test('readMachO picks the arm64 slice of a fat binary and says where it starts', () => {
  const slice = thinMachO(commands);
  const fat = Buffer.alloc(4096);
  fat.writeUInt32BE(0xcafebabe, 0);
  fat.writeUInt32BE(2, 4);
  fat.writeUInt32BE(12, 8);
  fat.writeUInt32BE(1024, 16);
  fat.writeUInt32BE(100, 20);
  fat.writeUInt32BE(0x0100000c, 28);
  fat.writeUInt32BE(2048, 36);
  fat.writeUInt32BE(slice.length, 40);
  slice.copy(fat, 2048);
  const result = readMachO(fat);
  assert.equal(result.fat, true);
  assert.equal(result.sliceOffset, 2048);
  assert.deepEqual(result.slices, [{ cputype: 12, offset: 1024 }, { cputype: 0x0100000c, offset: 2048 }]);
  assert.equal(result.headerEnd, 2048 + slice.length);
  assert.equal(result.encrypted, true);
  // The slice starts beyond what was read.
  assert.match(readMachO(fat.subarray(0, 512)).unread, /slice/);
});

test('readMachO never throws on bad input', () => {
  assert.match(readMachO(Buffer.from('not a mach-o at all, only some text')).unread, /Mach-O/);
  assert.match(readMachO(Buffer.alloc(2)).unread, /short/);
  assert.match(readMachO(thinMachO(commands).subarray(0, 40)).unread, /load commands/);
  const absurd = thinMachO(commands);
  absurd.writeUInt32LE(0xffffffff, 16);
  absurd.writeUInt32LE(0xffffffff, 20);
  assert.match(readMachO(absurd).unread, /load commands/);
});

test('inflatePrefix takes a truncated deflate stream; compressedBytesForHeaders finds the shortest one', () => {
  const noise = Buffer.alloc(200_000);
  for (let i = 0; i < noise.length; i += 1) noise[i] = (i * 2654435761) >>> 13;
  const program = Buffer.concat([thinMachO(commands), noise]);
  const compressed = deflateRawSync(program);
  const prefix = compressed.subarray(0, Math.floor(compressed.length / 2));
  const inflated = inflatePrefix(prefix, 8);
  assert.ok(inflated.length > 0 && inflated.length < program.length);
  assert.ok(program.subarray(0, inflated.length).equals(inflated));

  const needed = compressedBytesForHeaders(prefix, 8);
  assert.ok(needed > 0 && needed < 1024, `needed ${needed}`);
  assert.equal(readMachO(inflatePrefix(prefix.subarray(0, needed), 8)).unread, undefined);
  assert.notEqual(readMachO(inflatePrefix(prefix.subarray(0, needed - 1), 8)).unread, undefined);
  assert.equal(compressedBytesForHeaders(thinMachO(commands), 0), thinMachO(commands).length);
});

test('inflatePrefix gives nothing for data that is not deflate, or an unknown method', () => {
  assert.equal(inflatePrefix(Buffer.from([0xff, 0xff, 0xff, 0xff]), 8), null);
  assert.equal(inflatePrefix(Buffer.from('x'), 14), null);
});

// ---- Network -----------------------------------------------------------------

function sampleIpa() {
  const plist = {
    CFBundleIdentifier: 'com.example.app',
    CFBundleExecutable: 'App',
    CFBundleDisplayName: 'Example',
    CFBundleIcons: { CFBundlePrimaryIcon: { CFBundleIconFiles: ['AppIcon'] } },
    NSCameraUsageDescription: 'why',
    UIRequiredDeviceCapabilities: ['arm64'],
  };
  return buildZip([
    { name: 'iTunesMetadata.plist', data: 'secret apple id' },
    { name: `${APP}filler`, data: Buffer.alloc(300_000), method: 0 }, // keeps the file above out of the tail
    { name: `${APP}Info.plist`, data: encodeBplist(plist) },
    { name: `${APP}App`, data: thinMachO(commands) },
    { name: `${APP}Frameworks/Tweak.dylib`, data: 'lib' },
    { name: `${APP}AppIcon@2x.png`, data: 'png' },
  ]);
}

const client = (fetch) => createPoliteClient({ fetch, userAgent: 'test-agent', delayMs: 250, timeoutMs: 1000, clock: fakeClock() });

test('readSample reads size, tail, Info.plist and, when asked, the start of the main program; never iTunesMetadata', async () => {
  const url = 'https://host.example/a.ipa';
  const zip = sampleIpa();
  const fetch = fakeFetch({ [url]: zip });
  const read = await readSample(url, { client: client(fetch), withMain: true });

  assert.deepEqual(fetch.requests.map((r) => r.method), ['HEAD', 'GET', 'GET', 'GET']);
  assert.equal(read.files.iTunesMetadata.compressedSize > 0, true);
  const secret = zip.indexOf('iTunesMetadata.plist') + 'iTunesMetadata.plist'.length;
  for (const request of fetch.requests.filter((r) => r.range)) {
    const [start, end] = request.range.slice(6).split('-').map(Number);
    assert.ok(start > secret + 30 || end < secret, `${request.range} includes iTunesMetadata.plist`);
  }
  assert.equal(read.size, zip.length);
  assert.equal(read.plist.executable, 'App');
  assert.equal(read.plist.displayName, 'Example');
  assert.deepEqual(read.plist.permissions, ['NSCameraUsageDescription']);
  assert.deepEqual(read.plist.requiredCapabilities, ['arm64']);
  assert.equal(read.icon.largest.name, 'AppIcon@2x.png');
  assert.deepEqual(read.program.mach.loads, ['@rpath/Tweak.dylib', '@rpath/Weak.dylib']);
  assert.equal(read.program.method, 8);
  assert.equal(read.requests.base, 3);
  assert.equal(read.requests.main, 1);
  assert.ok(read.bytes.base > 0 && read.bytes.main > 0);
});

test('readSample without the main program reports its method and size only', async () => {
  const url = 'https://host.example/a.ipa';
  const fetch = fakeFetch({ [url]: sampleIpa() });
  const read = await readSample(url, { client: client(fetch), withMain: false });
  assert.equal(fetch.requests.length, 3);
  assert.equal(read.program.method, 8);
  assert.ok(read.program.compressedSize > 0);
  assert.equal(read.program.mach, undefined);
});

test('the client sends the User-Agent, keeps one request at a time and stops asking a host that refuses', async () => {
  let active = 0;
  let worst = 0;
  const agents = [];
  const hosts = [];
  const fetch = async (url, init) => {
    hosts.push(new URL(url).host);
    agents.push(init.headers['user-agent']);
    active += 1;
    worst = Math.max(worst, active);
    await new Promise((resolve) => setImmediate(resolve));
    active -= 1;
    return new Response('', { status: url.includes('busy') ? 429 : 200 });
  };
  const polite = client(fetch);
  await Promise.all([
    polite.request('https://ok.example/1', { method: 'HEAD' }),
    polite.request('https://ok.example/2', { method: 'HEAD' }),
  ]);
  await assert.rejects(polite.request('https://busy.example/1', { method: 'HEAD' }), /429/);
  await assert.rejects(polite.request('https://busy.example/2', { method: 'HEAD' }), /refused/);
  assert.equal(worst, 1);
  assert.deepEqual(hosts, ['ok.example', 'ok.example', 'busy.example']);
  assert.ok(agents.every((agent) => agent === 'test-agent'));
});

test('renderReport gives every section, and nothing from iTunesMetadata.plist beyond its presence', async () => {
  const url = 'https://host.example/a.ipa';
  const read = await readSample(url, { client: client(fakeFetch({ [url]: sampleIpa() })), withMain: true });
  const records = new Map([[url, { url, status: 'ok', bundleID: 'com.example.app', version: '1.0', libraries: ['Tweak.dylib'] }]]);
  const config = { ignoredLibraries: [], ipaReads: { concurrency: { default: 2 }, delayMs: 250 } };
  const report = renderReport({ reads: [{ ...read, group: 'g', tweaked: true, weight: 1 }], failures: [], records, config });
  for (const heading of ['Frameworks', 'Libraries outside', 'Bundles', 'iTunesMetadata.plist', 'Icons', 'Main program', 'Tweak files', 'File names with many contents', 'Facts store size', 'The full re-read']) {
    assert.ok(report.includes(`## ${heading}`), heading);
  }
  assert.ok(!report.includes('secret'));
  assert.ok(!report.includes('NaN') && !report.includes('undefined'));
});

test('a host that ignores ranges is not downloaded in full', async () => {
  let cancelled = false;
  const fetch = async (url, init) => {
    if (init.method === 'HEAD') return new Response(null, { status: 200, headers: { 'content-length': '50000000' } });
    return new Response(new ReadableStream({ pull: (c) => c.enqueue(new Uint8Array(1000)), cancel: () => { cancelled = true; } }), { status: 200 });
  };
  await assert.rejects(readSample('https://h.example/a.ipa', { client: client(fetch) }), /range/);
  assert.equal(cancelled, true);
});

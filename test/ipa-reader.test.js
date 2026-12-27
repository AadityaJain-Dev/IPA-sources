import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createIpaReader, FileError, HostTroubleError, ConnectionError, parseRetryAfter, WHOLE_FILE_LIMIT } from '../src/ipa-reader.js';
import { fakeFetch, makeIpa, serve } from './helpers/fake-host.js';
import { buildZip, dos } from './helpers/zip-builder.js';
import { arrayObject, buildBplist, stringObject, encodeBplist } from './helpers/bplist-builder.js';
import { crc32 } from 'node:zlib';
import { findLocalHeader } from '../src/zip.js';
import { randomBytes } from 'node:crypto';

const URL_A = 'https://github.com/o/r/releases/download/v1/App.ipa';

test('reads the facts of an IPA with explicit ranges only', async () => {
  const ipa = makeIpa({ bundleID: 'com.google.ios.youtube', minOS: '16.0', families: [1, 2], version: '21.50.4', build: '21.50.4', libraries: ['YTKACE.dylib', 'libswiftCore.dylib'], extensions: ['Widget'], prefixBytes: 300_000 });
  const fetch = fakeFetch({ [URL_A]: ipa });
  const facts = await createIpaReader({ fetch })(URL_A);
  assert.deepEqual(facts, {
    size: ipa.length,
    bundleID: 'com.google.ios.youtube',
    minOSVersion: '16.0',
    deviceFamilies: ['iphone', 'ipad'],
    version: '21.50.4',
    buildVersion: '21.50.4',
    extensions: ['Widget'],
    libraries: ['YTKACE.dylib'],
    frameworks: [],
    bundles: [],
    tweakFiles: [{ path: 'Frameworks/YTKACE.dylib', crc32: crc32('lib'), size: 3 }],
    hasITunesMetadata: false,
    packedAt: null,
    lastModified: null,
    appStore: null,
    displayName: null,
    executable: null,
    iconFiles: [],
    requiredCapabilities: [],
    permissions: [],
    main: { unread: 'Info.plist names no executable' },
  });
  assert.equal(fetch.requests[0].method, 'HEAD');
  assert.ok(fetch.requests.slice(1).every((r) => /^bytes=\d+-\d+$/.test(r.range)), 'never a suffix range');
  const fetched = fetch.requests.slice(1).reduce((sum, r) => { const [a, b] = r.range.slice(6).split('-').map(Number); return sum + b - a + 1; }, 0);
  assert.ok(fetched < ipa.length / 2, 'reads only a small part of the file');
});

test('reads an XML Info.plist and a ZIP64 archive', async () => {
  const fetch = fakeFetch({ [URL_A]: makeIpa({ binaryPlist: false, zip64: true, minOS: '14.0' }) });
  const facts = await createIpaReader({ fetch })(URL_A);
  assert.equal(facts.minOSVersion, '14.0');
  assert.equal(facts.bundleID, 'com.example.app');
});

test('falls back to a one-byte range when HEAD gives no size', async () => {
  const ipa = makeIpa();
  const facts = await createIpaReader({ fetch: fakeFetch({ [URL_A]: (r) => (r.method === 'HEAD' ? new Response(null, { status: 405 }) : r.serve(ipa)) }) })(URL_A);
  assert.equal(facts.size, ipa.length);
});

test('broken files are FileErrors', async () => {
  const reader = createIpaReader({
    fetch: fakeFetch({
      'https://h/notzip.ipa': Buffer.alloc(5000, 7),
      'https://h/noplist.ipa': buildZip([{ name: 'Payload/App.app/App', data: 'x' }]),
      'https://h/badplist.ipa': buildZip([{ name: 'Payload/App.app/Info.plist', data: '<plist><dict><key>a</key></dict></plist>' }]),
    }),
  });
  await assert.rejects(reader('https://h/notzip.ipa'), FileError);
  await assert.rejects(reader('https://h/noplist.ipa'), /No Payload/);
  await assert.rejects(reader('https://h/badplist.ipa'), (e) => e instanceof FileError && /Info.plist/.test(e.message));
  await assert.rejects(reader('https://h/missing.ipa'), (e) => e instanceof FileError && /404/.test(e.message));
});

test('a hostile Info.plist is a FileError, not a hang', async () => {
  const levels = 7;
  const bomb = buildBplist([
    ...Array.from({ length: levels }, (_, i) => arrayObject(Array(14).fill(i + 1))),
    stringObject('x'),
  ]);
  const fetch = fakeFetch({ [URL_A]: buildZip([{ name: 'Payload/App.app/Info.plist', data: bomb }]) });
  await assert.rejects(createIpaReader({ fetch })(URL_A), (e) => e instanceof FileError && /^Info\.plist: /.test(e.message));
});

test('a host that ignores ranges: small files are read whole once, big ones fail', async () => {
  const ipa = makeIpa({ prefixBytes: 1_000_000 });
  const small = fakeFetch({ [URL_A]: (r) => (r.method === 'HEAD' ? serve(ipa, 'HEAD') : serve(ipa, 'GET', null)) });
  const facts = await createIpaReader({ fetch: small })(URL_A);
  assert.equal(facts.size, ipa.length);
  assert.equal(small.requests.filter((r) => r.method === 'GET').length, 1, 'downloaded once, then sliced');

  const big = fakeFetch({ [URL_A]: (r) => (r.method === 'HEAD' ? new Response(null, { headers: { 'content-length': String(WHOLE_FILE_LIMIT + 1) } }) : serve(ipa, 'GET', null)) });
  await assert.rejects(createIpaReader({ fetch: big })(URL_A), (e) => e instanceof FileError && /range requests/.test(e.message));
});

test('a host with no size on HEAD that answers a range with the whole file is downloaded only once', async () => {
  const ipa = makeIpa();
  const host = fakeFetch({ [URL_A]: (r) => (r.method === 'HEAD' ? new Response(null, { status: 200 }) : serve(ipa, 'GET', null)) });
  const facts = await createIpaReader({ fetch: host })(URL_A);
  assert.equal(facts.size, ipa.length);
  assert.equal(host.requests.filter((r) => r.method === 'GET').length, 1);
});

// Damage seen in real patched IPAs (AppTesters): offsets in the zip index that do not match the data.
function setCentralOffset(zip, name, offset) {
  for (let i = zip.indexOf(Buffer.from('504b0102', 'hex')); i !== -1; i = zip.indexOf(Buffer.from('504b0102', 'hex'), i + 1)) {
    if (zip.subarray(i + 46, i + 46 + zip.readUInt16LE(i + 28)).toString() === name) zip.writeUInt32LE(offset, i + 42);
  }
  return zip;
}
function shortenListOffset(zip, by) {
  const eocd = zip.length - 22;
  zip.writeUInt32LE(zip.readUInt32LE(eocd + 12) + by, eocd + 12);
  zip.writeUInt32LE(zip.readUInt32LE(eocd + 16) - by, eocd + 16);
  return zip;
}
const PLIST = 'Payload/App.app/Info.plist';

test('damaged zip: a file list that starts later than recorded is still read, with a note', async () => {
  const zip = shortenListOffset(makeIpa({ libraries: ['Tweak.dylib'], extensions: ['Widget'] }), 12);
  const facts = await createIpaReader({ fetch: fakeFetch({ [URL_A]: zip }) })(URL_A);
  assert.equal(facts.bundleID, 'com.example.app');
  assert.deepEqual(facts.libraries, ['Tweak.dylib']);
  assert.match(facts.damaged, /file list starts 12 bytes later/);
});

test('damaged zip: Info.plist a little after its recorded offset is found', async () => {
  const zip = makeIpa({ prefixBytes: 500 });
  setCentralOffset(zip, PLIST, 400);
  const facts = await createIpaReader({ fetch: fakeFetch({ [URL_A]: zip }) })(URL_A);
  assert.equal(facts.version, '1.0');
  assert.match(facts.damaged, /Info\.plist is 100 bytes from/);
});

test('damaged zip: Info.plist nowhere near its offset gives partial facts, never another file\'s data', async () => {
  const zip = makeIpa({ libraries: ['Tweak.dylib'], prefixBytes: 3000 });
  setCentralOffset(zip, PLIST, findLocalHeader(zip, 'Payload/App.app/App'));
  const facts = await createIpaReader({ fetch: fakeFetch({ [URL_A]: zip }) })(URL_A);
  assert.equal(facts.bundleID, null);
  assert.equal(facts.minOSVersion, null);
  assert.deepEqual(facts.libraries, ['Tweak.dylib']);
  assert.equal(facts.size, zip.length);
  assert.match(facts.damaged, /Info\.plist is not where/);
});

test('rate limits, blocks and outages are host trouble with Retry-After', async () => {
  const fetch = fakeFetch({ [URL_A]: () => new Response('slow down', { status: 429, headers: { 'retry-after': '120' } }) });
  await assert.rejects(createIpaReader({ fetch })(URL_A), (e) => e instanceof HostTroubleError && e.status === 429 && e.retryAfterMs === 120_000);
});

test('no answer at all is a ConnectionError; a timeout is host trouble', async () => {
  const refused = async () => { throw new TypeError('fetch failed', { cause: { code: 'ECONNREFUSED' } }); };
  await assert.rejects(createIpaReader({ fetch: refused })(URL_A), (e) => e instanceof ConnectionError && /ECONNREFUSED/.test(e.message));
  const hanging = (url, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason)));
  const keepAlive = setTimeout(() => {}, 5000); // a real socket would keep the event loop running
  await assert.rejects(createIpaReader({ fetch: hanging, timeoutMs: 20 })(URL_A), (e) => e instanceof HostTroubleError && !(e instanceof ConnectionError) && /timed out/.test(e.message));
  clearTimeout(keepAlive);
});

test('parses Retry-After as seconds or a date', () => {
  assert.equal(parseRetryAfter('30'), 30_000);
  assert.equal(parseRetryAfter('Tue, 22 Dec 2026 00:01:00 GMT', Date.parse('2026-12-22T00:00:00Z')), 60_000);
  assert.equal(parseRetryAfter(null), null);
});

test('an Info.plist packed with LZMA is not read: the file list is kept and the IPA is marked unchecked', async () => {
  const zip = makeIpa({ libraries: ['Tweak.dylib'], extensions: ['Widget'] });
  const local = findLocalHeader(zip, PLIST);
  zip.writeUInt16LE(14, local + 8);
  for (let i = zip.indexOf(Buffer.from('504b0102', 'hex')); i !== -1; i = zip.indexOf(Buffer.from('504b0102', 'hex'), i + 1)) {
    if (zip.subarray(i + 46, i + 46 + zip.readUInt16LE(i + 28)).toString() === PLIST) zip.writeUInt16LE(14, i + 10);
  }
  const fetch = fakeFetch({ [URL_A]: zip });
  const facts = await createIpaReader({ fetch })(URL_A);
  assert.equal(facts.unchecked, 'Info.plist is packed with LZMA, which is not read here');
  assert.equal(facts.damaged, undefined);
  assert.equal(facts.bundleID, null);
  assert.deepEqual(facts.libraries, ['Tweak.dylib']);
  assert.equal(facts.size, zip.length);
});

// The facts from the file list and Info.plist, which need no request of their own.
function richIpa() {
  const plist = encodeBplist({
    CFBundleIdentifier: 'com.google.ios.youtube',
    CFBundleDisplayName: 'YouTube',
    CFBundleExecutable: 'YouTube',
    CFBundleIcons: { CFBundlePrimaryIcon: { CFBundleIconFiles: ['AppIcon60x60'] } },
    UIRequiredDeviceCapabilities: ['arm64'],
    NSCameraUsageDescription: 'Record.',
  });
  return buildZip([
    { name: 'iTunesMetadata.plist', data: 'private', ...dos(2026, 5, 6, 7, 8, 10) },
    { name: 'Payload/App.app/Info.plist', data: plist },
    { name: 'Payload/App.app/Frameworks/CydiaSubstrate.framework/CydiaSubstrate', data: 'x' },
    { name: 'Payload/App.app/YTLite.bundle/en.lproj/Localizable.strings', data: 'strings' },
    { name: 'Payload/App.app/YTLite.dylib', data: 'tweak' },
  ]);
}
const RICH_LIST_FACTS = {
  frameworks: ['CydiaSubstrate'],
  bundles: ['YTLite'],
  tweakFiles: [
    { path: 'YTLite.bundle/en.lproj/Localizable.strings', crc32: crc32('strings'), size: 7 },
    { path: 'YTLite.dylib', crc32: crc32('tweak'), size: 5 },
  ],
  hasITunesMetadata: true,
  packedAt: '2026-05-06T07:08:10',
};
const pick = (object, keys) => Object.fromEntries(keys.map((key) => [key, object[key]]));

/** Serves `zip`, adding `headers` to the HEAD answer. */
const withHead = (zip, headers, status = 200) => fakeFetch({
  [URL_A]: (r) => (r.method === 'HEAD' ? new Response(null, { status, headers: { 'content-length': String(zip.length), ...headers } }) : r.serve(zip)),
});

test('keeps the facts from the file list, Info.plist and Last-Modified, with no request for them alone', async () => {
  const zip = richIpa();
  const fetch = withHead(zip, { 'last-modified': 'Wed, 06 May 2026 09:30:00 GMT' });
  const facts = await createIpaReader({ fetch })(URL_A);
  assert.deepEqual(pick(facts, Object.keys(RICH_LIST_FACTS)), RICH_LIST_FACTS);
  assert.equal(facts.lastModified, '2026-05-06T09:30:00.000Z');
  assert.equal(facts.displayName, 'YouTube');
  assert.equal(facts.executable, 'YouTube');
  assert.deepEqual(facts.iconFiles, ['AppIcon60x60']);
  assert.deepEqual(facts.requiredCapabilities, ['arm64']);
  assert.deepEqual(facts.permissions, ['NSCameraUsageDescription']);
  assert.deepEqual(facts.libraries, ['YTLite.dylib']);
  assert.equal(fetch.requests.length, 4, 'HEAD, the tail, iTunesMetadata.plist and Info.plist');
});

test('lastModified is null without a readable Last-Modified header on a good HEAD', async () => {
  const zip = richIpa();
  for (const fetch of [
    withHead(zip, {}),
    withHead(zip, { 'last-modified': 'yesterday' }),
    withHead(zip, { 'last-modified': 'Wed, 06 May 2026 09:30:00 GMT' }, 405),
  ]) {
    const facts = await createIpaReader({ fetch })(URL_A);
    assert.equal(facts.lastModified, null);
    assert.equal(facts.size, zip.length);
  }
});

test('a build whose Info.plist is not read still keeps the file list facts', async () => {
  const zip = richIpa();
  zip.writeUInt16LE(14, findLocalHeader(zip, PLIST) + 8);
  patchCentral(zip, PLIST, (buffer, at) => buffer.writeUInt16LE(14, at + 10));
  const unchecked = await createIpaReader({ fetch: withHead(zip, {}) })(URL_A);
  const lost = richIpa();
  patchCentral(lost, PLIST, (buffer, at) => buffer.writeUInt32LE(findLocalHeader(buffer, 'Payload/App.app/YTLite.dylib'), at + 42));
  const partial = await createIpaReader({ fetch: withHead(lost, {}) })(URL_A);
  assert.ok(unchecked.unchecked && partial.damaged);
  for (const facts of [unchecked, partial]) {
    assert.deepEqual(pick(facts, Object.keys(RICH_LIST_FACTS)), RICH_LIST_FACTS);
    for (const key of ['bundleID', 'displayName', 'executable', 'iconFiles', 'requiredCapabilities', 'permissions', 'main']) assert.equal(facts[key], null, key);
  }
});

// Single files (readZipEntry): later steps read the program, iTunesMetadata.plist, tweak files and so on.
const TEXT = Buffer.from(Array.from({ length: 4000 }, (_, i) => `line ${i} ${(i * 7919) % 10007}`).join('\n'));
const NOISE = randomBytes(300_000); // does not compress, so a partial read has to stop early
const ENTRIES = [
  { name: 'iTunesMetadata.plist', data: TEXT, method: 8 },
  { name: 'Payload/App.app/Tweak.dylib', data: TEXT, method: 0 },
  { name: 'Payload/App.app/App', data: NOISE, method: 8 },
  { name: 'Payload/App.app/last', data: 'end', method: 0 },
];
const PROGRAM = 'Payload/App.app/App';
const CAPS = { maxCompressed: 1_000_000, maxBytes: 1_000_000 };
const fileError = (pattern) => (error) => error instanceof FileError && pattern.test(error.message);
// Far enough from the end that no entry is inside the tail already downloaded.
const bigZip = () => buildZip(ENTRIES, { prefix: Buffer.alloc(200_000) });

/** Opens `zip` on a fake host; `ranges()` is what was asked for since then. */
async function openZip(zip) {
  const fetch = fakeFetch({ [URL_A]: zip });
  const ipa = await createIpaReader({ fetch }).open(URL_A);
  const opened = fetch.requests.length;
  const ranges = () => fetch.requests.slice(opened).map((r) => r.range.slice(6).split('-').map(Number));
  return { ipa, ranges };
}

/** Changes `name`'s record in the central directory: write(zip, recordStart). */
function patchCentral(zip, name, write) {
  const signature = Buffer.from('504b0102', 'hex');
  for (let i = zip.indexOf(signature); i !== -1; i = zip.indexOf(signature, i + 1)) {
    if (zip.subarray(i + 46, i + 46 + zip.readUInt16LE(i + 28)).toString() === name) write(zip, i);
  }
  return zip;
}

test('readZipEntry reads a stored and a deflated entry, with exactly one range each', async () => {
  const { ipa, ranges } = await openZip(bigZip());
  assert.deepEqual(await ipa.readZipEntry('Payload/App.app/Tweak.dylib', CAPS), TEXT);
  assert.equal(ranges().length, 1);
  assert.deepEqual(await ipa.readZipEntry('iTunesMetadata.plist', CAPS), TEXT);
  assert.equal(ranges().length, 2);
  assert.deepEqual(await ipa.readZipEntry(PROGRAM, CAPS), NOISE);
  assert.equal(ranges().length, 3);
});

test('readZipEntry: partial reads only the capped start of a large entry', async () => {
  const { ipa, ranges } = await openZip(bigZip());
  const start = await ipa.readZipEntry(PROGRAM, { maxCompressed: 32_000, maxBytes: 1_000_000, partial: true });
  assert.ok(start.length > 30_000 && start.length <= 32_000);
  assert.deepEqual(start, NOISE.subarray(0, start.length));
  assert.equal(ranges().length, 1);
  const [[from, to]] = ranges();
  assert.ok(to - from < 32_000 + 2000);
  assert.deepEqual(await ipa.readZipEntry(PROGRAM, { maxCompressed: 32_000, maxBytes: 100, partial: true }), NOISE.subarray(0, 100));
});

test('readZipEntry: an entry over a cap is an error, not a cut file', async () => {
  const { ipa, ranges } = await openZip(bigZip());
  await assert.rejects(ipa.readZipEntry(PROGRAM, { maxCompressed: 32_000, maxBytes: 1_000_000 }), fileError(/over the 32000 byte cap/));
  assert.equal(ranges().length, 0, 'nothing downloaded');
  await assert.rejects(ipa.readZipEntry('iTunesMetadata.plist', { maxCompressed: 1_000_000, maxBytes: 100 }), fileError(/more than 100 bytes/));
});

test('readZipEntry: a local header with a longer extra field than the central one', async () => {
  for (const [extra, requests] of [[200, 1], [5000, 2]]) {
    const files = [{ name: 'a.bin', data: TEXT, method: 0, localExtra: Buffer.alloc(extra, 1) }, { name: 'b', data: NOISE, method: 0 }];
    const { ipa, ranges } = await openZip(buildZip(files, { prefix: Buffer.alloc(200_000) }));
    assert.deepEqual(await ipa.readZipEntry('a.bin', CAPS), TEXT);
    assert.equal(ranges().length, requests, `${extra} extra bytes`);
  }
});

test('readZipEntry: a missing entry is a clear error and downloads nothing', async () => {
  const { ipa, ranges } = await openZip(bigZip());
  await assert.rejects(ipa.readZipEntry('Payload/App.app/Nope', CAPS), fileError(/Nope is not in the zip/));
  assert.equal(ranges().length, 0);
});

test('readZipEntry: offsets and sizes from the file are never trusted', async () => {
  const name = 'Payload/App.app/last';
  const length = bigZip().length;
  const patched = (write) => openZip(patchCentral(bigZip(), name, write));

  const outside = await patched((zip, at) => zip.writeUInt32LE(0xfffffff0, at + 42));
  await assert.rejects(outside.ipa.readZipEntry(name, CAPS), fileError(/points outside the file/));
  assert.equal(outside.ranges().length, 0);

  // Another file's header: never that file's data.
  const other = await patched((zip, at) => zip.writeUInt32LE(200_000, at + 42));
  await assert.rejects(other.ipa.readZipEntry(name, CAPS), fileError(/not where the zip's file list says/));

  // A size far past the end of the file: only what the caps and the file allow is asked for.
  const huge = await patched((zip, at) => zip.writeUInt32LE(0xfffffff0, at + 20));
  await assert.rejects(huge.ipa.readZipEntry(name, CAPS), fileError(/over the 1000000 byte cap/));
  assert.equal(huge.ranges().length, 0);
  const start = await huge.ipa.readZipEntry(name, { ...CAPS, partial: true });
  assert.equal(start.subarray(0, 3).toString(), 'end');
  await assert.rejects(huge.ipa.readZipEntry(name, { maxCompressed: 0xffffffff, maxBytes: 1_000_000 }), fileError(/cut short/));
  assert.ok(huge.ranges().every(([, to]) => to < length));

  const lzma = await patched((zip, at) => zip.writeUInt16LE(14, at + 10));
  await assert.rejects(lzma.ipa.readZipEntry(name, CAPS), fileError(/Unsupported compression method 14/));
  assert.equal(lzma.ranges().length, 0);
});

test('readZipEntry: a header a little after its recorded offset is found', async () => {
  const zip = patchCentral(bigZip(), 'iTunesMetadata.plist', (buffer, at) => buffer.writeUInt32LE(199_900, at + 42));
  const { ipa } = await openZip(zip);
  assert.deepEqual(await ipa.readZipEntry('iTunesMetadata.plist', CAPS), TEXT);
});

test('readZipEntry: a UTF-8 name without the UTF-8 flag (macOS zips) is found', async () => {
  const zip = buildZip([{ name: 'Payload/App.app/Ünï.txt', data: 'hello' }, ENTRIES[3]]);
  zip.writeUInt16LE(0, zip.indexOf(Buffer.from('504b0102', 'hex')) + 8);
  const { ipa } = await openZip(zip);
  assert.equal((await ipa.readZipEntry(ipa.entries[0].name, CAPS)).toString(), 'hello');
});

test('readZipEntry: host trouble is reported as such, and a host without ranges is read once', async () => {
  const zip = bigZip();
  let limited = false;
  const fetch = fakeFetch({ [URL_A]: (r) => (limited ? new Response('', { status: 429 }) : r.serve(zip)) });
  const ipa = await createIpaReader({ fetch }).open(URL_A);
  limited = true;
  await assert.rejects(ipa.readZipEntry(PROGRAM, CAPS), (e) => e instanceof HostTroubleError && e.status === 429);

  const whole = fakeFetch({ [URL_A]: (r) => (r.method === 'HEAD' ? serve(zip, 'HEAD') : serve(zip, 'GET', null)) });
  const opened = await createIpaReader({ fetch: whole }).open(URL_A);
  assert.deepEqual(await opened.readZipEntry(PROGRAM, CAPS), NOISE);
  assert.equal(whole.requests.filter((r) => r.method === 'GET').length, 1);
});

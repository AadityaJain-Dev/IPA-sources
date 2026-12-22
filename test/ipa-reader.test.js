import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createIpaReader, FileError, HostTroubleError, ConnectionError, parseRetryAfter, WHOLE_FILE_LIMIT } from '../src/ipa-reader.js';
import { fakeFetch, makeIpa, serve } from './helpers/fake-host.js';
import { buildZip } from './helpers/zip-builder.js';
import { findLocalHeader } from '../src/zip.js';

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

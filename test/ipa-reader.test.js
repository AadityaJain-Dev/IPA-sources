import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createIpaReader, FileError, HostTroubleError, ConnectionError, parseRetryAfter, WHOLE_FILE_LIMIT } from '../src/ipa-reader.js';
import { fakeFetch, makeIpa, serve } from './helpers/fake-host.js';
import { buildZip } from './helpers/zip-builder.js';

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

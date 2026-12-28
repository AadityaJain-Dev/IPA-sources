import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseFeed, FeedError, FEED_LIMITS } from '../src/feed-parser.js';
import { groupVariants } from '../src/variants.js';
import { buildSourceFile } from '../src/source-file.js';
import { FactsMap } from '../src/facts-store.js';

const fixture = (name) => readFileSync(new URL(`fixtures/feeds/${name}`, import.meta.url), 'utf8');
const feed = (...apps) => JSON.stringify({ name: 'F', apps });
const URL_A = 'https://example.com/a.ipa';
const app = (fields = {}) => ({ name: 'A', bundleIdentifier: 'com.example.a', version: '1.0', downloadURL: URL_A, ...fields });
const skippedCount = (result) => result.skipped.reduce((sum, problem) => sum + problem.count, 0);

test('a versions[] feed gives one Entry per version, in the Aggregate Repo\'s shape and feed order', () => {
  const { entries, meta, skipped } = parseFeed(fixture('versions.json'));

  assert.deepEqual(meta, {
    name: 'Example Torrent Source',
    identifier: 'com.example.torrent.source',
    iconURL: 'https://example.com/torrent/icon.png',
    website: 'https://example.com/torrent',
  });
  assert.deepEqual(skipped, []);
  assert.deepEqual(entries.map((e) => [e.name, e.version]), [['ExampleTorrent', '2.1.0'], ['ExampleTorrent', '2.0.0'], ['Example Game', '1.12.1.']]);
  const url = 'https://github.com/example/torrent/releases/download/v2.1.0/ExampleTorrent.ipa';
  assert.deepEqual(entries[0], {
    name: 'ExampleTorrent',
    bundleIdentifier: 'com.example.torrent',
    developerName: 'Example Dev',
    subtitle: 'Torrent client',
    localizedDescription: 'Downloads torrents.\r\nRuns in the background.',
    iconURL: 'https://example.com/torrent/app.png',
    tintColor: '#F19E69',
    category: 'utilities',
    screenshots: ['https://example.com/torrent/1.png'],
    screenshotURLs: ['https://example.com/torrent/1.png'],
    versions: [{ version: '2.1.0', buildVersion: '21', date: '2026-12-20T10:15:00Z', localizedDescription: 'Fixes crashes.', downloadURL: url, size: 24000000, minOSVersion: '16.0' }],
    version: '2.1.0',
    buildVersion: '21',
    versionDate: '2026-12-20T10:15:00Z',
    downloadURL: url,
    size: 24000000,
    minOSVersion: '16.0',
  });
  // Empty strings and lists are left out rather than copied.
  assert.deepEqual(Object.keys(entries[2]), ['name', 'bundleIdentifier', 'localizedDescription', 'iconURL', 'tintColor', 'versions', 'version', 'versionDate', 'downloadURL', 'size']);
});

test('a flat feed goes through the same path', () => {
  const { entries, meta, skipped } = parseFeed(fixture('flat.json'));

  assert.equal(meta.name, 'Example IPA Library');
  assert.equal(meta.identifier, 'com.example.ipalibrary');
  assert.deepEqual(skipped, []);
  const url = 'https://example.com/library/ipas/Stream-2.0.7.ipa';
  assert.deepEqual(entries[0], {
    name: 'Stream-2.0.7',
    bundleIdentifier: 'com.example.stream',
    developerName: 'Example x Library',
    localizedDescription: 'A player.',
    iconURL: 'https://example.com/library/stream.png',
    tintColor: 'FFC300',
    screenshotURLs: ['https://example.com/library/s1.png', 'https://example.com/library/s2.png'],
    versions: [{ version: '2.0.7', date: '2026-12-18', localizedDescription: 'Now with plugins.', downloadURL: url, size: 45000000 }],
    version: '2.0.7',
    versionDate: '2026-12-18',
    downloadURL: url,
    size: 45000000,
  });
  assert.deepEqual(entries.map((e) => e.version), ['2.0.7', '2.0.6']);
});

test('both shapes give the same Entry for the same build', () => {
  const version = { version: '1.0', buildVersion: '2', date: '2026-12-01', downloadURL: URL_A, size: 5, minOSVersion: '15.0' };
  const nested = parseFeed(feed({ name: 'A', bundleIdentifier: 'com.example.a', versions: [{ ...version, localizedDescription: 'New' }] }));
  const flat = parseFeed(feed({ name: 'A', bundleIdentifier: 'com.example.a', ...version, date: undefined, versionDate: '2026-12-01', versionDescription: 'New' }));
  assert.deepEqual(flat.entries, nested.entries);
});

test('the ESign file gives Entries, with no code of its own', () => {
  const { entries, meta, skipped } = parseFeed(fixture('esign.json'));
  assert.deepEqual(entries.map((e) => [e.name, e.version, e.versionDate, e.size]), [['Music++', '9.0.2', '2026-12-11', 98000000], ['Emulator', '2.8-15.', '2026-09-30', 51000000]]);
  assert.deepEqual(meta, { name: 'Example TrollStore Library', identifier: 'com.example.trollstore.esign', iconURL: null, website: null });
  assert.deepEqual(skipped, []);
});

test('the Feather file gives Entries, with no code of its own', () => {
  const { entries, skipped } = parseFeed(fixture('feather.json'));
  assert.equal(entries.length, 1);
  assert.equal(entries[0].size, 15000000, 'a size written as a string of digits is read');
  assert.equal('appPermissions' in entries[0], false);
  assert.equal('permissions' in entries[0], false);
  assert.deepEqual(skipped, []);
});

test('versions[] wins over the flat fields, which are read when there is no version list', () => {
  const nested = parseFeed(feed(app({ version: '9', versions: [{ version: '2', downloadURL: URL_A }] })));
  assert.deepEqual(nested.entries.map((e) => e.version), ['2']);
  for (const versions of [[], 'x', null]) {
    assert.deepEqual(parseFeed(feed(app({ versions }))).entries.map((e) => e.version), ['1.0']);
  }
});

test('a version of a versions[] app takes nothing version-specific from the app\'s flat fields', () => {
  const { entries } = parseFeed(feed(app({ buildVersion: '7', minOSVersion: '17.0', size: 9, versionDate: '2026-12-01', versions: [{ version: '2', downloadURL: URL_A }] })));
  assert.deepEqual(entries[0].versions, [{ version: '2', downloadURL: URL_A }]);
  for (const key of ['buildVersion', 'minOSVersion', 'size', 'versionDate']) assert.equal(key in entries[0], false, key);
});

test('a version without an HTTPS downloadURL is skipped and counted', () => {
  const bad = ['http://example.com/a.ipa', 'ftp://example.com/a.ipa', 'javascript:alert(1)', 'https:a.ipa', 'https://', '/a.ipa', '', 5, null, undefined, `https://example.com/${'a'.repeat(FEED_LIMITS.url)}`];
  const versions = [...bad.map((downloadURL) => ({ version: '1', downloadURL })), { version: '2', downloadURL: ' HTTPS://example.com/b.ipa ' }];
  const result = parseFeed(feed(app({ versions }), app({ downloadURL: 'http://example.com/flat.ipa' })));

  assert.deepEqual(result.entries.map((e) => e.downloadURL), ['HTTPS://example.com/b.ipa']);
  assert.deepEqual(result.skipped, [{ reason: 'no HTTPS downloadURL', count: bad.length + 1 }]);
});

test('%40 becomes @ in the path of a GitHub release download link, and nowhere else', () => {
  const download = (downloadURL) => parseFeed(feed(app({ downloadURL }))).entries[0].downloadURL;
  const release = 'https://github.com/o/r/releases/download/v1/';

  assert.equal(download(`${release}A%40b%40c.ipa?x=%40`), `${release}A@b@c.ipa?x=%40`);
  for (const url of [`${release}A%2540.ipa`, 'https://example.com/o/r/releases/download/v1/A%40.ipa', 'https://github.com/o/r/raw/main/A%40.ipa']) {
    assert.equal(download(url), url);
  }
});

test('a document that is not a feed throws FeedError, without quoting it', () => {
  const documents = ['null', '<!DOCTYPE html><html><body>secret-token</body></html>', '{ "apps": "x" }', '{ "name": "secret-token" }', '[]', '"secret-token"', '5', '', '{ "apps": [] ', `${'['.repeat(200000)}`];
  for (const text of documents) {
    assert.throws(() => parseFeed(text), (error) => error instanceof FeedError && !error.message.includes('secret-token'), text.slice(0, 40));
  }
  for (const value of [null, undefined, 5, {}]) assert.throws(() => parseFeed(value), FeedError);
});

test('a byte order mark is ignored, and an empty app list is a feed with no Entries', () => {
  assert.equal(parseFeed(`\uFEFF${feed(app())}`).entries.length, 1);
  assert.deepEqual(parseFeed('{"apps":[]}'), { entries: [], meta: { name: null, identifier: null, iconURL: null, website: null }, skipped: [] });
});

test('meta keeps only text and http(s) links', () => {
  const { meta } = parseFeed(JSON.stringify({ name: ' Repo ', identifier: 7, iconURL: 'javascript:alert(1)', website: { a: 1 }, apps: [] }));
  assert.deepEqual(meta, { name: 'Repo', identifier: null, iconURL: null, website: null });
});

test('odd fields never throw, and nothing downstream can choke on them', () => {
  const trap = { toString: 1, valueOf: 1 };
  const odd = Object.fromEntries(['name', 'bundleIdentifier', 'developerName', 'subtitle', 'localizedDescription', 'iconURL', 'tintColor', 'category', 'version', 'buildVersion', 'versionDate', 'versionDescription', 'size', 'minOSVersion'].map((key) => [key, trap]));
  const result = parseFeed(feed(null, 5, 'x', [], { ...odd, downloadURL: URL_A, screenshots: { iphone: trap, ipad: [null, trap, { imageURL: trap }] }, screenshotURLs: trap }, { name: 'B', versions: [null, 'x', { downloadURL: URL_A, date: trap }] }));

  assert.equal(result.entries.length, 2);
  assert.deepEqual(result.entries[0], { versions: [{ downloadURL: URL_A }], downloadURL: URL_A });
  assert.deepEqual(result.skipped, [{ reason: 'app is not an object', count: 4 }, { reason: 'version is not an object', count: 2 }]);
  assert.doesNotThrow(() => build(result.entries));
});

test('numbers where text is expected become text, and sizes that are not whole bytes are dropped', () => {
  const [entry] = parseFeed(feed(app({ version: 2.5, buildVersion: 12, minOSVersion: 16 }))).entries;
  assert.deepEqual([entry.version, entry.buildVersion, entry.minOSVersion], ['2.5', '12', '16']);
  for (const size of [-1, 1.5, '12 MB', 2 ** 60, '9'.repeat(30), true]) {
    assert.equal('size' in parseFeed(feed(app({ size }))).entries[0], false, String(size));
  }
});

test('long text is cut, long identities are dropped, and screenshot lists are capped', () => {
  const long = 'x'.repeat(100000);
  const shots = Array.from({ length: 500 }, (_, i) => `https://example.com/${i}.png`);
  const [entry] = parseFeed(feed(app({ name: `${'n'.repeat(FEED_LIMITS.name - 1)}😀`, localizedDescription: long, bundleIdentifier: long, version: long, screenshotURLs: shots, screenshots: { iphone: shots } }))).entries;

  assert.equal(entry.name, 'n'.repeat(FEED_LIMITS.name - 1), 'no half of a surrogate pair is left');
  assert.equal(entry.localizedDescription.length, FEED_LIMITS.description);
  assert.equal('bundleIdentifier' in entry, false);
  assert.equal('version' in entry, false);
  assert.equal(entry.screenshotURLs.length, FEED_LIMITS.screenshots);
  assert.equal(entry.screenshots.iphone.length, FEED_LIMITS.screenshots);
});

test('versions over the limit are skipped and counted', () => {
  const versions = Array.from({ length: FEED_LIMITS.entries + 2 }, (_, i) => ({ version: String(i), downloadURL: URL_A }));
  const result = parseFeed(feed(app({ versions }), app()));
  assert.equal(result.entries.length, FEED_LIMITS.entries);
  assert.equal(skippedCount(result), 3);
  assert.deepEqual(result.skipped, [{ reason: `over the limit of ${FEED_LIMITS.entries} versions`, count: 3 }]);
});

test('a document over the size limit throws FeedError', () => {
  assert.throws(() => parseFeed(`${feed(app())}${' '.repeat(FEED_LIMITS.text)}`), FeedError);
});

const config = { identifierPrefix: 'x', baseURL: 'https://example.com', ignoredLibraries: [], makers: [] };
function build(entries) {
  const facts = new FactsMap();
  const grouped = groupVariants('feed', entries, { facts, registry: { sources: {}, libraries: [] }, config });
  return buildSourceFile({ slug: 'feed', name: 'Feed', kind: 'repository' }, grouped, { config, facts, iconURL: null });
}

test('the Entries of every fixture build into a valid Source File', () => {
  for (const name of ['versions.json', 'flat.json', 'esign.json', 'feather.json']) {
    const { entries } = parseFeed(fixture(name));
    const { file, dropped } = build(entries);
    assert.deepEqual(dropped, [], name);
    assert.equal(file.apps.reduce((sum, a) => sum + a.versions.length, 0), entries.length, name);
  }
});

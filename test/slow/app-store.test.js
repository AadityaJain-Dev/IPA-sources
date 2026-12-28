// The App Store lookup inside a whole build: what it keeps in the state, and what of it is published.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { validateApp } from '../../src/source-file.js';
import { validateConfig } from '../../src/config.js';
import { runBuild } from '../../src/pipeline.js';
import { readPassStore } from '../../src/pass-store.js';
import { tilePNG } from '../../src/icons.js';
import { fakeFetch, fakeClock, makeIpa } from '../helpers/fake-host.js';

const config = validateConfig({
  aggregateURL: 'https://fastsign.dev/repo.json',
  baseURL: 'https://example.github.io/ipa-sources',
  identifierPrefix: 'io.github.example.ipa-sources',
  ipaReads: { delayMs: 0, timeoutMs: 5000 },
});
const sourcesFile = JSON.parse(readFileSync(new URL('../../sources.json', import.meta.url), 'utf8'));
const temp = () => mkdtempSync(join(tmpdir(), 'app-store-'));
const ipaURL = 'https://github.com/utmapp/UTM/releases/download/v1/UTM.ipa';
const aggregate = JSON.stringify({ apps: [{ name: 'UTM', bundleIdentifier: 'com.json.UTM', version: '4.6.4', versionDate: '2026-12-01', size: 1, downloadURL: ipaURL, iconURL: 'https://github.com/utmapp.png?size=256' }] });

function network(lookup) {
  const files = fakeFetch({
    [config.aggregateURL]: () => new Response(aggregate, { status: 200 }),
    [ipaURL]: makeIpa({ bundleID: 'com.utmapp.UTM', version: '4.6.4' }),
    'https://github.com/utmapp.png?size=256': tilePNG('U', 'avatar'),
  });
  const asked = [];
  const fetch = async (url, init) => {
    if (new URL(url).hostname !== 'itunes.apple.com') return files(url, init);
    asked.push(new URL(url));
    return lookup();
  };
  return Object.assign(fetch, { asked });
}

const build = (out, fetch, options) => runBuild({ ...options, config, out, sourcesFile, fetch, clock: fakeClock(), now: () => new Date('2026-12-28T03:00:00Z') });
const sourceFiles = (out) => readdirSync(join(out, 'site', 'sources')).sort().map((name) => [name, readFileSync(join(out, 'site', 'sources', name), 'utf8')]);

test('the build records what the App Store says about the IPA\'s bundle ID, and publishes only the category', async () => {
  const out = temp();
  const fetch = network(() => new Response(JSON.stringify({ results: [{ trackId: 1, bundleId: 'com.utmapp.UTM', trackName: 'FromTheStore', primaryGenreId: 6002, primaryGenreName: 'Utilities' }] })));
  const { report } = await build(out, fetch);
  assert.deepEqual(fetch.asked.map((url) => url.searchParams.get('bundleId')), ['com.utmapp.UTM'], 'the IPA\'s bundle ID, not the JSON\'s or the Variant ID');
  assert.equal(readPassStore(join(out, '_state', 'app-store.jsonl')).get('com.utmapp.UTM').trackName, 'FromTheStore');
  assert.match(report, /^- App Store lookup: 1 requests, 1 found, 0 missing, 0 failed$/m);
  for (const [name, text] of sourceFiles(out)) assert.ok(!text.includes('FromTheStore'), name);
  const apps = sourceFiles(out).flatMap(([, text]) => JSON.parse(text).apps);
  assert.deepEqual(apps.map((app) => app.category), ['utilities']);
});

test('the App Store\'s iPhone screenshots are published, never iPad ones, and none for an app the store lacks', async () => {
  const out = temp();
  const results = [{ trackId: 1, bundleId: 'com.utmapp.UTM', screenshotUrls: ['https://a/s.png', 'nope'], ipadScreenshotUrls: ['https://a/pad.png'] }];
  await build(out, network(() => new Response(JSON.stringify({ results }))));
  const apps = () => sourceFiles(out).flatMap(([, text]) => JSON.parse(text).apps);
  const expected = { iphone: ['https://a/s.png'] };
  assert.deepEqual(apps()[0].screenshots, expected);
  assert.deepEqual(apps()[0].screenshotURLs, expected.iphone);
  assert.deepEqual(validateApp(apps()[0]), []);

  // A later run that reads no IPA still has them, from the state.
  await build(out, network(() => new Response('{"results":[]}')), { budget: 0 });
  assert.deepEqual(apps()[0].screenshots, expected);

  const none = temp();
  await build(none, network(() => new Response('{"results":[]}')));
  assert.equal(readPassStore(join(none, '_state', 'app-store.jsonl')).get('com.utmapp.UTM').status, 'missing');
  for (const [name, text] of sourceFiles(none)) assert.ok(!text.includes('screenshot'), name);
});

test('a run whose every lookup fails still publishes the same files, and says so', async () => {
  const good = temp();
  await build(good, network(() => new Response('{"results":[]}')));
  const out = temp();
  const fetch = network(() => new Response('bad gateway', { status: 502 }));
  const { report } = await build(out, fetch);
  assert.equal(fetch.asked.length, 2);
  assert.match(report, /^- App Store lookup: 2 requests, 0 found, 0 missing, 1 failed \(HTTP 502\)$/m);
  assert.deepEqual(sourceFiles(out), sourceFiles(good));
  assert.ok(existsSync(join(out, 'site', 'index.json')));
  assert.ok(!existsSync(join(out, '_state', 'app-store.jsonl')), 'nothing to keep yet');
});

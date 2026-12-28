// The build and the seed read the public feeds of feeds.json (docs/design.md "Pipeline", "Collect").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { validateConfig } from '../../src/config.js';
import { runBuild, runSeed } from '../../src/pipeline.js';
import { fakeFetch, fakeClock, makeIpa } from '../helpers/fake-host.js';

const temp = () => mkdtempSync(join(tmpdir(), 'feeds-'));
const config = validateConfig({
  aggregateURL: 'https://fastsign.dev/repo.json',
  baseURL: 'https://example.github.io/ipa-sources',
  identifierPrefix: 'io.github.example.ipa-sources',
  stripDescriptionPatterns: ['\\s*Join us$'],
  excludedOrigins: ['host:excluded.example'],
  ipaReads: { maxPerRun: 100, concurrency: { default: 2 }, delayMs: 0, timeoutMs: 5000, maxTries: 3 },
});

const ipaURL = (name) => `https://files.example/${name}.ipa`;
const app = (name) => ({ name, bundleIdentifier: `com.example.${name}`, version: '1.0', versionDate: '2026-12-01', downloadURL: ipaURL(name), size: 1, iconURL: 'https://files.example/icon.png' });
const FEED_URL = 'https://alpha.example/apps.json';
const ipas = (names) => Object.fromEntries(names.map((name) => [ipaURL(name), makeIpa({ bundleID: `com.example.${name}`, version: '1.0', build: '1' })]));
const feeds = [{ slug: 'alpha', url: FEED_URL }];

function aggregate(names) {
  const path = join(temp(), 'repo.json');
  writeFileSync(path, JSON.stringify({ apps: names.map(app) }));
  return path;
}

test('a feed\'s Entries are cleaned and published, and a 304 the next day keeps them published', async () => {
  const out = temp();
  const body = JSON.stringify({
    name: 'Alpha',
    identifier: 'com.alpha',
    website: 'https://alpha.example/',
    apps: [
      { ...app('one'), localizedDescription: 'Text Join us' },
      app('two'),
      { ...app('gone'), downloadURL: 'https://excluded.example/gone.ipa' },
      { name: 'no link' },
    ],
  });
  const conditions = [];
  let answer = () => new Response(body, { headers: { etag: '"v1"' } });
  const fake = fakeFetch({ ...ipas(['own', 'one', 'two']), [FEED_URL]: () => answer() });
  const fetch = (address, init) => {
    if (address === FEED_URL) conditions.push(init.headers['if-none-match']);
    return fake(address, init);
  };
  const options = { config, out, aggregateFile: aggregate(['own']), fetch, clock: fakeClock(), iconsDir: temp(), sourcesFile: { sources: [] }, feeds };
  const day = (date) => runBuild({ ...options, now: () => new Date(`${date}T12:00:00Z`) });
  const source = () => JSON.parse(readFileSync(join(out, 'site', 'sources', 'alpha.json'), 'utf8'));
  const record = () => JSON.parse(readFileSync(join(out, '_state', 'upstreams.json'), 'utf8'))['feed:alpha'];

  const first = await day('2026-12-01');
  const published = source();
  assert.deepEqual(published.apps.map((a) => a.bundleIdentifier).sort(), ['com.example.one', 'com.example.two']);
  assert.equal(published.apps.find((a) => a.name === 'one').localizedDescription.includes('Join us'), false);
  assert.match(first.report, /Skipped versions in feeds: alpha: no HTTPS downloadURL 1/);

  answer = () => new Response(null, { status: 304 });
  const second = await day('2026-12-02');
  assert.deepEqual(conditions, [undefined, '"v1"']);
  assert.deepEqual(source().apps, published.apps);
  assert.equal(source().website, 'https://alpha.example/');
  assert.equal(source().name, 'Alpha');
  assert.deepEqual(record(), { lastGoodRead: '2026-12-02', count: 3, http: { etag: '"v1"' }, identifier: 'com.alpha' });
  assert.doesNotMatch(second.report, /Failed inputs/);

  answer = () => new Response('<html>', { status: 200 });
  const third = await day('2026-12-03');
  assert.deepEqual(source().apps, published.apps);
  assert.match(third.report, /alpha: [^\n]*not valid JSON[^\n]*last good read 2026-12-02/);
});

test('the seed reads the feeds too', async () => {
  const stateDir = temp();
  const fetch = fakeFetch({ ...ipas(['own', 'one']), [FEED_URL]: Buffer.from(JSON.stringify({ apps: [app('one')] })) });
  const summary = await runSeed({ config, stateDir, aggregateFile: aggregate(['own']), fetch, clock: fakeClock(), feeds });
  assert.equal(summary.ok, 2);
});

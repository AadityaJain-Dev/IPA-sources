// The build and the seed start with Collect (spec "Pipeline").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { validateConfig } from '../../src/config.js';
import { runBuild, runSeed } from '../../src/pipeline.js';
import { aggregateCollector } from '../../src/aggregate.js';
import { openArchive } from '../../src/entry-archive.js';
import { fakeFetch, fakeClock, makeIpa } from '../helpers/fake-host.js';

const temp = () => mkdtempSync(join(tmpdir(), 'collect-'));
const config = validateConfig({
  aggregateURL: 'https://fastsign.dev/repo.json',
  baseURL: 'https://example.github.io/ipa-sources',
  identifierPrefix: 'io.github.example.ipa-sources',
  ipaReads: { maxPerRun: 100, concurrency: { default: 2 }, delayMs: 0, timeoutMs: 5000, maxTries: 3 },
});

test('the seed inspects the IPAs of the Entries its Collectors give', async () => {
  const stateDir = temp();
  const url = 'https://example.com/a.ipa';
  const fetch = fakeFetch({ [url]: makeIpa({ bundleID: 'com.example.a', version: '1.0', build: '1' }) });
  let given;
  const fake = {
    id: 'fake',
    collect: async (ctx) => {
      given = ctx;
      return [{ input: 'feed:fake', entries: [{ name: 'A', version: '1.0', downloadURL: url }] }];
    },
  };
  const summary = await runSeed({ config, stateDir, fetch, clock: fakeClock(), collectors: [fake] });
  assert.equal(summary.ok, 1);
  assert.equal(summary.totals.urls, 1);
  assert.ok(!fetch.requests.some((r) => r.url === config.aggregateURL));
  assert.ok(given.hostState instanceof Map);
  assert.equal(given.archive.lines.size, 0);
  assert.equal(existsSync(join(stateDir, 'entry-archive')), false, 'the archive is only read');
});

test('a broken repo.json stops the build and the seed before anything is written', async () => {
  const aggregateFile = join(temp(), 'repo.json');
  writeFileSync(aggregateFile, '{ "apps": [');
  const options = { config, aggregateFile, fetch: fakeFetch({}), clock: fakeClock() };

  const out = temp();
  await assert.rejects(runBuild({ ...options, out, sourcesFile: { sources: [] } }), SyntaxError);
  assert.deepEqual(readdirSync(out, { recursive: true }), ['_state']);

  const stateDir = temp();
  await assert.rejects(runSeed({ ...options, stateDir }), SyntaxError);
  assert.deepEqual(readdirSync(stateDir), []);
});

test('the build publishes a feed\'s own Source, and an Entry never moves once archived', async () => {
  const out = temp();
  const aggregateFile = join(temp(), 'repo.json');
  const url = (name) => `https://bridge.example/${name}.ipa`;
  const item = (name) => ({ name, bundleIdentifier: `com.example.${name}`, version: '1.0', versionDate: '2026-12-01', downloadURL: url(name), size: 1, iconURL: 'https://bridge.example/icon.png' });
  writeFileSync(aggregateFile, JSON.stringify({ apps: [item('early')] }));
  const fetch = fakeFetch(Object.fromEntries(['early', 'fed'].map((name) => [url(name), makeIpa({ bundleID: `com.example.${name}`, version: '1.0', build: '1' })])));
  const bridge = { id: 'feeds', collect: async () => [{ input: 'feed:bridge', entries: [item('early'), item('fed')], meta: { name: 'The Bridge' } }] };
  const feeds = [{ slug: 'bridge', private: true }, { slug: 'empty', private: true }];
  const options = { config, out, aggregateFile, fetch, clock: fakeClock(), iconsDir: temp(), sourcesFile: { sources: [] }, feeds };
  const read = (name) => JSON.parse(readFileSync(join(out, 'site', name), 'utf8'));
  const apps = (slug) => read(`sources/${slug}.json`).apps.map((app) => app.bundleIdentifier);

  await runBuild({ ...options, collectors: [aggregateCollector()], feeds: [] });
  assert.deepEqual(apps('unclassified'), ['com.example.early']);

  const second = await runBuild({ ...options, collectors: [aggregateCollector(), bridge] });
  assert.deepEqual(apps('bridge'), ['com.example.fed']);
  assert.deepEqual(apps('unclassified'), ['com.example.early'], 'first seen through the Aggregate Repo');
  assert.deepEqual(read('index.json').sources.map((s) => [s.slug, s.name, s.trust]), [['bridge', 'The Bridge', 'standard'], ['unclassified', 'Unclassified', 'standard']]);
  assert.equal(read('index.json').aggregate.entries, 1);
  assert.match(second.report, /Feeds with no Entries[^\n]*: empty/);
  assert.equal(openArchive(join(out, '_state', 'entry-archive')).lines.get(url('fed')).sourceSlug, 'bridge');

  // The feed is no longer listed: what only it named goes to Unclassified, and the report says so.
  const third = await runBuild({ ...options, collectors: [aggregateCollector()], feeds: [] });
  assert.deepEqual(apps('unclassified').sort(), ['com.example.early', 'com.example.fed']);
  assert.match(third.report, /no longer in feeds\.json[^\n]*: bridge 1/);
});

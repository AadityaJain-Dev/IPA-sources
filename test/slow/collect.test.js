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

test('a failing feed leaves the run green: its Entries stay published, and its record its last good read', async () => {
  const out = temp();
  const aggregateFile = join(temp(), 'repo.json');
  const url = (name) => `https://bridge.example/${name}.ipa`;
  const names = Array.from({ length: 10 }, (_, i) => `app${i}`);
  const item = (name) => ({ name, bundleIdentifier: `com.example.${name}`, version: '1.0', versionDate: '2026-12-01', downloadURL: url(name), size: 1, iconURL: 'https://bridge.example/icon.png' });
  writeFileSync(aggregateFile, JSON.stringify({ apps: [item('app0'), item('own')] }));
  const fetch = fakeFetch(Object.fromEntries([...names, 'own'].map((name) => [url(name), makeIpa({ bundleID: `com.example.${name}`, version: '1.0', build: '1' })])));
  const feed = (result) => ({ id: 'feed:bridge', collect: async () => [{ input: 'feed:bridge', ...result() }] });
  const whole = () => ({ entries: names.map(item), meta: { name: 'The Bridge', website: 'https://bridge.example/' }, http: { etag: '"1"' } });
  const options = { config, out, aggregateFile, fetch, clock: fakeClock(), iconsDir: temp(), sourcesFile: { sources: [] }, feeds: [{ slug: 'bridge', private: true }] };
  const day = (date, collector) => runBuild({ ...options, now: () => new Date(`${date}T12:00:00Z`), collectors: [aggregateCollector(), collector] });
  const source = () => JSON.parse(readFileSync(join(out, 'site', 'sources', 'bridge.json'), 'utf8'));
  const record = () => JSON.parse(readFileSync(join(out, '_state', 'upstreams.json'), 'utf8'))['feed:bridge'];

  await day('2026-12-01', feed(whole));
  const first = source();
  assert.equal(first.apps.length, 10);
  const good = { lastGoodRead: '2026-12-01', count: 10, http: { etag: '"1"' } };
  assert.deepEqual(record(), good);

  const failures = {
    boom: () => { throw new Error('boom at https://private.example/secret.json'); },
    'fewer than': () => ({ entries: [item('app1')], http: { etag: '"2"' } }),
  };
  for (const [why, result] of Object.entries(failures)) {
    const run = await day('2026-12-02', feed(result));
    assert.deepEqual(source().apps, first.apps, why);
    assert.equal(source().website, 'https://bridge.example/');
    assert.equal(source().name, 'The Bridge');
    assert.deepEqual(record(), good);
    assert.match(run.report, new RegExp(`bridge: [^\\n]*${why}[^\\n]*last good read 2026-12-01`));
    assert.doesNotMatch(run.report, /private\.example|secret/);
  }

  // A 304 re-lists from the archive, the Entry the Aggregate Repo also lists included, though the feed failed before.
  let relisted;
  const unchanged = {
    id: 'feed:bridge',
    collect: async ({ archive, state }) => {
      assert.deepEqual(state, { http: { etag: '"1"' }, lastGoodRead: '2026-12-01' });
      relisted = [...archive.lines.values()].filter((line) => 'feed:bridge' in line.from).map((line) => line.entry);
      return [{ input: 'feed:bridge', entries: relisted, notModified: true }];
    },
  };
  const third = await day('2026-12-03', unchanged);
  assert.equal(relisted.length, 10);
  assert.deepEqual(record(), { ...good, lastGoodRead: '2026-12-03' });
  assert.deepEqual(source().apps, first.apps);
  assert.equal(source().website, 'https://bridge.example/');
  assert.doesNotMatch(third.report, /Failed inputs/);
});

test('index.json and the page say since when a Source\'s inputs could not be read', async () => {
  const out = temp();
  const aggregateFile = join(temp(), 'repo.json');
  const url = (host, name) => `https://${host}/${name}.ipa`;
  const item = (host, name) => ({ name, bundleIdentifier: `com.example.${name}`, version: '1.0', versionDate: '2026-12-01', downloadURL: url(host, name), size: 1, iconURL: `https://${host}/icon.png` });
  const listed = { broken: item('broken.example', 'broken'), same: item('same.example', 'same'), dead: item('shared.example', 'dead'), live: item('shared.example', 'live') };
  const own = item('own.example', 'own');
  // Listed by its feed and by the Aggregate Repo.
  const both = item('both.example', 'both');
  writeFileSync(aggregateFile, JSON.stringify({ apps: [own, both] }));
  const fetch = fakeFetch(Object.fromEntries([...Object.values(listed), own, both].map((entry) => [entry.downloadURL, makeIpa({ bundleID: entry.bundleIdentifier, version: '1.0', build: '1' })])));
  const feed = (slug, entry, result = {}) => ({ id: `feed:${slug}`, collect: async () => [{ input: `feed:${slug}`, entries: [entry], ...result }] });
  const failing = (slug) => ({ id: `feed:${slug}`, collect: async () => { throw new Error('HTTP 500'); } });
  const host = (slug, name) => ({ slug, name: slug, kind: 'website', match: [{ host: name }] });
  const options = {
    config, out, aggregateFile, fetch, clock: fakeClock(), iconsDir: temp(),
    sourcesFile: { sources: [host('both', 'both.example'), host('own', 'own.example'), host('shared', 'shared.example')] },
    feeds: ['both', 'broken', 'dead', 'live', 'same'].map((slug) => ({ slug, private: true })),
  };
  const day = (date, collectors) => runBuild({ ...options, now: () => new Date(`${date}T12:00:00Z`), collectors: [aggregateCollector(), ...collectors] });
  const lastReads = (run) => Object.fromEntries(run.index.sources.map((s) => [s.slug, s.lastRead]));
  const page = () => readFileSync(join(out, 'site', 'index.html'), 'utf8');
  const row = (slug) => page().match(new RegExp(`<tr[^>]* data-slug="${slug}"[\\s\\S]*?</tr>`))[0];

  const first = await day('2026-12-01', [feed('both', both), feed('broken', listed.broken), feed('dead', listed.dead), feed('live', listed.live), feed('same', listed.same)]);
  assert.deepEqual(lastReads(first), { both: '2026-12-01', broken: '2026-12-01', own: '2026-12-01', same: '2026-12-01', shared: '2026-12-01', unclassified: null });
  assert.doesNotMatch(page(), /Not updated since/);

  const later = await day('2026-12-16', [failing('both'), failing('broken'), failing('dead'), feed('live', listed.live), feed('same', listed.same, { notModified: true })]);
  assert.deepEqual(lastReads(later), { both: '2026-12-16', broken: '2026-12-01', own: '2026-12-16', same: '2026-12-16', shared: '2026-12-16', unclassified: null });
  assert.equal(JSON.parse(readFileSync(join(out, 'site', 'sources', 'broken.json'), 'utf8')).apps.length, 1);
  assert.match(row('broken'), /Not updated since 2026-12-01/);
  for (const slug of ['both', 'own', 'same', 'shared']) assert.doesNotMatch(row(slug), /Not updated since/, slug);

  // A feed taken out of feeds.json no longer counts, nor the Aggregate Repo for an Entry it dropped.
  writeFileSync(aggregateFile, JSON.stringify({ apps: [own] }));
  const removed = await runBuild({ ...options, feeds: [], now: () => new Date('2026-12-17T12:00:00Z'), collectors: [aggregateCollector()] });
  assert.equal(lastReads(removed).shared, null);
  assert.equal(lastReads(removed).both, null);
  assert.equal(lastReads(removed).own, '2026-12-17');
});

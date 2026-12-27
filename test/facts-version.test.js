// The Facts version and the re-read it selects. Only version 1 exists so far, so tests inject version 2.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { validateConfig } from '../src/config.js';
import { FACTS_VERSION, factsVersionOf, openFactsStore, readFactsFile, pickRecord } from '../src/facts-store.js';
import { createIpaReader } from '../src/ipa-reader.js';
import { inspect, selectWork } from '../src/inspector.js';
import { runBuild, runSeed, mergeFacts, factTotals } from '../src/pipeline.js';
import { renderSeedReport } from '../src/site.js';
import { fakeFetch, fakeClock, makeIpa } from './helpers/fake-host.js';

const config = validateConfig({
  aggregateURL: 'https://fastsign.dev/repo.json',
  baseURL: 'https://example.github.io/x',
  identifierPrefix: 'io.github.example.x',
  ipaReads: { maxPerRun: 1000, concurrency: { default: 2 }, delayMs: 0, timeoutMs: 1000, maxTries: 3 },
});

const temp = (prefix) => mkdtempSync(join(tmpdir(), prefix));
const gh = (n) => `https://github.com/o/r/releases/download/v${n}/App${n}.ipa`;
const other = (n) => `https://files.example.com/App${n}.ipa`;
const okRecord = (url, extra = {}) => ({ url, status: 'ok', checkedAt: '2026-12-01T00:00:00.000Z', bundleID: 'com.example.app', size: 1, ...extra });

function setup(files, records = []) {
  const path = join(temp('facts-version-'), 'ipa-facts.jsonl');
  writeFileSync(path, records.map((r) => `${JSON.stringify(r)}\n`).join(''));
  const fetch = fakeFetch(files);
  const clock = fakeClock();
  const store = openFactsStore(path);
  const readIpa = createIpaReader({ fetch, now: clock.now });
  return { fetch, store, path, run: (urls, options = {}) => inspect(urls, { store, readIpa, config, clock, ...options }) };
}

const entry = (url, name = 'App') => ({ name, bundleIdentifier: 'com.example.app', version: '1.0', versionDate: '2026-12-01', downloadURL: url, size: 1 });
const aggregate = (urls) => ({ name: 'Aggregate', apps: urls.map((url, i) => entry(url, `App ${i}`)) });
const requested = (fetch) => [...new Set(fetch.requests.map((r) => r.url))].filter((url) => url.endsWith('.ipa'));

test('the Facts version is still 1; it becomes 2 only when both new reads have landed', () => {
  assert.equal(FACTS_VERSION, 1);
  assert.equal(factsVersionOf({ url: gh(1), status: 'ok' }), 1, 'a record without factsVersion is version 1');
  assert.equal(factsVersionOf({ url: gh(1), status: 'ok', factsVersion: 2 }), 2);
});

test('new records carry the Facts version, failed ones too', async () => {
  const current = setup({ [gh(1)]: makeIpa() });
  await current.run([gh(1), gh(2)]);
  assert.equal(current.store.facts.get(gh(1)).factsVersion, FACTS_VERSION);
  assert.equal(current.store.facts.get(gh(2)).factsVersion, FACTS_VERSION);

  const injected = setup({ [gh(1)]: makeIpa() });
  await injected.run([gh(1)], { factsVersion: 2 });
  assert.equal(readFactsFile(injected.path).get(gh(1)).factsVersion, 2);
});

test('selectWork with upgrade: never tried, due retries, upgrades, then due rechecks', () => {
  const now = Date.parse('2026-12-22T00:00:00Z');
  const past = '2026-12-01T00:00:00Z';
  const facts = new Map([
    [gh(1), { url: gh(1), status: 'unreadable', tries: 3, lastTriedAt: past, nextTryAt: past }],
    [gh(2), okRecord(gh(2))],
    [gh(3), { url: gh(3), status: 'failed', tries: 1, nextTryAt: past }],
    [gh(5), okRecord(gh(5), { factsVersion: 2 })],
    [gh(6), okRecord(gh(6), { factsVersion: 1 })],
  ]);
  const urls = [gh(1), gh(2), gh(3), gh(4), gh(5), gh(6)];
  const selection = selectWork(urls, facts, { now, upgrade: true, factsVersion: 2 });
  assert.deepEqual(selection.work, [gh(4), gh(3), gh(2), gh(6), gh(1)]);
  assert.equal(selection.upgrades, 2);

  const limited = selectWork(urls, facts, { now, upgrade: true, factsVersion: 2, budget: 3 });
  assert.deepEqual(limited.work, [gh(4), gh(3), gh(2)]);
  assert.equal(limited.overBudget, 2);

  const held = selectWork(urls, facts, { now, upgrade: true, factsVersion: 2, skipHosts: new Set(['github.com']) });
  assert.deepEqual(held.work, []);
  assert.equal(held.upgrades, 0);
  assert.equal(held.heldByHost.get('github.com'), 5);

  assert.equal(selectWork(urls, facts, { now, upgrade: true }).upgrades, 0, 'nothing is below the current version 1');
});

test('selectWork without upgrade, and the daily build, skip records below the current version', async () => {
  const facts = new Map([[gh(1), okRecord(gh(1))]]);
  const selection = selectWork([gh(1), gh(2)], facts, { now: 0, factsVersion: 2 });
  assert.deepEqual(selection.work, [gh(2)]);
  assert.equal(selection.upgrades, 0);

  const out = temp('publish-');
  const urls = [other(1), other(2)];
  const files = {
    [config.aggregateURL]: () => new Response(JSON.stringify(aggregate(urls)), { status: 200 }),
    [other(1)]: makeIpa(),
    [other(2)]: makeIpa(),
  };
  const sourcesFile = JSON.parse(readFileSync(new URL('../sources.json', import.meta.url), 'utf8'));
  await runBuild({ config, out, sourcesFile, fetch: fakeFetch(files), clock: fakeClock(), budget: 1 });
  const path = join(out, '_state', 'ipa-facts.jsonl');
  const first = [...readFactsFile(path).values()];
  assert.equal(first.length, 1);

  const fetch = fakeFetch(files);
  await runBuild({ config, out, sourcesFile, fetch, clock: fakeClock(), factsVersion: 2 });
  assert.deepEqual(requested(fetch), urls.filter((url) => url !== first[0].url), 'only the new IPA is read');
  const records = readFactsFile(path);
  assert.equal(records.get(first[0].url).factsVersion, 1, 'the daily build never upgrades');
  assert.equal(records.get(requested(fetch)[0]).factsVersion, 2, 'it reads new IPAs at the current version');
});

test('an upgrade replaces the version 1 record', async () => {
  const { store, path, run } = setup({ [gh(1)]: makeIpa({ version: '2.0' }) }, [okRecord(gh(1))]);
  const summary = await run([gh(1)], { upgrade: true, factsVersion: 2 });
  assert.equal(summary.ok, 1);
  assert.equal(store.facts.get(gh(1)).version, '2.0');
  assert.equal(readFactsFile(path).get(gh(1)).factsVersion, 2);
});

test('a failed upgrade keeps the version 1 record and is tried again on the next seed', async () => {
  const old = okRecord(gh(1));
  const { fetch, store, path, run } = setup({}, [old]);
  const summary = await run([gh(1)], { upgrade: true, factsVersion: 2 });
  assert.equal(summary.done, 1);
  assert.equal(summary.ok, 0);
  assert.equal(summary.failed, 1);
  assert.deepEqual(summary.failedUpgrades, [{ url: gh(1), reason: 'HEAD: HTTP 404' }]);
  assert.deepEqual(store.facts.get(gh(1)), old);
  store.compact();
  assert.deepEqual(readFactsFile(path).get(gh(1)), old);

  fetch.requests.length = 0;
  const again = await run([gh(1)], { upgrade: true, factsVersion: 2 });
  assert.equal(again.total, 1);
  assert.ok(fetch.requests.length > 0);
});

test('an upgrade that can no longer read the bundle ID counts as failed', async () => {
  // Info.plist is packed with LZMA here, so the read is `ok` but knows less than the record it would replace.
  const ipa = makeIpa();
  const central = ipa.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
  ipa.writeUInt16LE(14, central + 10);
  const old = okRecord(gh(1));
  const { store, run } = setup({ [gh(1)]: ipa }, [old]);
  const summary = await run([gh(1)], { upgrade: true, factsVersion: 2 });
  assert.equal(summary.failed, 1);
  assert.match(summary.failedUpgrades[0].reason, /LZMA/);
  assert.deepEqual(store.facts.get(gh(1)), old);
});

test('merging version 1 with version 2 keeps version 2, in both orders', () => {
  const v1 = okRecord(gh(1), { checkedAt: '2026-12-20T00:00:00Z' });
  const v2 = okRecord(gh(1), { checkedAt: '2026-12-10T00:00:00Z', factsVersion: 2 });
  assert.equal(pickRecord(v1, v2), v2, 'even though version 1 was read later');
  assert.equal(pickRecord(v2, v1), v2);
  assert.equal(mergeFacts(new Map([[v1.url, v1]]), new Map([[v2.url, v2]])).get(gh(1)), v2);
  assert.equal(mergeFacts(new Map([[v2.url, v2]]), new Map([[v1.url, v1]])).get(gh(1)), v2);

  const newer = okRecord(gh(1), { checkedAt: '2026-12-21T00:00:00Z', factsVersion: 2 });
  assert.equal(pickRecord(v2, newer), newer, 'at the same version the newer read wins');
  assert.equal(pickRecord(newer, v2), newer);

  const failed = { url: gh(1), status: 'failed', lastTriedAt: '2026-12-22T00:00:00Z', factsVersion: 2 };
  assert.equal(pickRecord(v1, failed), v1, 'a failure never replaces facts');
  assert.equal(pickRecord(failed, v1), v1);
});

test('seed re-reads records below the current version, and its report counts the ones left per host', async () => {
  const stateDir = temp('seed-version-');
  const urls = [gh(1), gh(2), other(1)];
  writeFileSync(join(stateDir, 'ipa-facts.jsonl'), urls.map((url) => `${JSON.stringify(okRecord(url))}\n`).join(''));
  const files = {
    [config.aggregateURL]: () => new Response(JSON.stringify(aggregate(urls)), { status: 200 }),
    [gh(1)]: makeIpa(),
    [other(1)]: makeIpa(),
  };
  const summary = await runSeed({ config, stateDir, fetch: fakeFetch(files), clock: fakeClock(), factsVersion: 2 });
  assert.equal(summary.upgrades, 3);
  assert.equal(summary.ok, 2);
  assert.equal(summary.totals.ok, 3);
  assert.equal(summary.totals.outdated, 1);
  assert.equal(summary.totals.byHost['github.com'].outdated, 1);
  assert.equal(summary.totals.byHost['files.example.com'].outdated, 0);

  const report = renderSeedReport(summary, { generatedAt: '2026-12-22T00:00:00Z' });
  assert.match(report, /- ok records below facts version 2 \(the next seed reads them again\): 1/);
  assert.match(report, /\| Host \| ok \| failed \| unreadable \| never tried \| below version 2 \|/);
  assert.match(report, /\| github\.com \| 2 \| 0 \| 0 \| 0 \| 1 \|/);
  assert.doesNotMatch(report, /\| files\.example\.com/, 'finished hosts are left out of the table');
  assert.match(report, /## Upgrades that failed \(old facts kept, tried again next seed\)\n\n- HEAD: HTTP 404/);

  const daily = factTotals(readFactsFile(join(stateDir, 'ipa-facts.jsonl')), urls);
  assert.equal(daily.outdated, 0, 'nothing is below the current version 1');
});

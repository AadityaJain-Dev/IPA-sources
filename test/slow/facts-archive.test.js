// The facts archive: records no published Entry points to are kept there instead of deleted (spec "Failure handling").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { openFactsStore, markAndPrune, restoreArchived, readFacts, ARCHIVE_DIR, FACTS_DIR, SHARD_FILES } from '../../src/facts-store.js';
import { runBuild, runSeed } from '../../src/pipeline.js';
import { ENTRY_ARCHIVE_DIR } from '../../src/entry-archive.js';
import { validateConfig } from '../../src/config.js';
import { fakeFetch, fakeClock, makeIpa } from '../helpers/fake-host.js';
import { storeLines } from '../helpers/facts.js';

const DAY = 86_400_000;
const NOW = Date.parse('2026-12-26T03:00:00Z');
const daysAgo = (n) => new Date(NOW - n * DAY).toISOString();
const temp = () => mkdtempSync(join(tmpdir(), 'facts-archive-'));
const gh = (n) => `https://github.com/o/r/releases/download/v${n}/a.ipa`;
const tg = (token, file = 'a.ipa') => `https://fastsign.dev/d/${token}/ipavault/${file}`;
const record = (url, extra = {}) => ({ url, status: 'ok', checkedAt: '2026-11-01T00:00:00.000Z', size: 1, ...extra });
const OPTIONS = { now: NOW, pruneAfterDays: 30 };

/** A state folder whose store holds `live` and whose archive holds `archived`, both compacted. */
function stateWith({ live = [], archived = [] } = {}) {
  const dir = temp();
  const open = () => ({ store: openFactsStore(join(dir, FACTS_DIR)), archive: openFactsStore(join(dir, ARCHIVE_DIR)) });
  const { store, archive } = open();
  for (const r of live) store.append(r);
  for (const r of archived) archive.append(r);
  store.compact();
  archive.compact();
  return { dir, store, archive, open };
}

/** The records on disk, by folder. */
const onDisk = (dir) => ({ live: [...readFacts(join(dir, FACTS_DIR)).values()], archived: [...readFacts(join(dir, ARCHIVE_DIR)).values()] });
const urls = (records) => records.map((r) => r.url).sort();

test('a record unpublished for more than the window moves to the archive; a younger one stays', () => {
  const { dir, store, archive } = stateWith({ live: [record(gh(1), { missingSince: daysAgo(31) }), record(gh(2), { missingSince: daysAgo(29) }), record(gh(3))] });
  const counts = markAndPrune(store.facts, [gh(3)], { ...OPTIONS, archive });
  store.compact();
  assert.deepEqual(counts, { marked: 0, cleared: 0, archived: 1 });
  assert.deepEqual(urls(onDisk(dir).live), [gh(2), gh(3)]);
  assert.deepEqual(onDisk(dir).archived, [record(gh(1), { missingSince: daysAgo(31) })], 'with everything it knew');
});

test('a record stays in the store while any published Entry points to it, under any token', () => {
  const { dir, store, archive } = stateWith({ live: [record(gh(1), { missingSince: daysAgo(400) }), record(tg('old'), { missingSince: daysAgo(400) })] });
  // Published Entries from several inputs: the Aggregate Repo's today, others later.
  const published = new Set([gh(1), tg('new')]);
  assert.deepEqual(markAndPrune(store.facts, published, { ...OPTIONS, archive }), { marked: 0, cleared: 2, archived: 0 });
  store.compact();
  assert.equal(onDisk(dir).live.length, 2);
  assert.deepEqual(onDisk(dir).archived, []);
});

test('an archived record comes back to the store when it is published again, under any token', () => {
  const { dir, store, archive } = stateWith({ archived: [record(tg('old'), { missingSince: daysAgo(90) }), record(gh(2), { missingSince: daysAgo(90) })] });
  assert.equal(restoreArchived(store, archive, [tg('new'), gh(9)]), 1);
  assert.deepEqual(onDisk(dir).live, [record(tg('old'))], 'without missingSince');
  assert.deepEqual(urls(onDisk(dir).archived), [gh(2)]);
  assert.equal(store.facts.get(tg('new')).status, 'ok');
  assert.equal(restoreArchived(store, archive, [tg('new'), gh(9)]), 0, 'a second pass changes nothing');
});

test('a record in both is one record afterwards: the better of the two', () => {
  const { dir, store, archive } = stateWith({
    live: [{ url: gh(1), status: 'failed', lastTriedAt: '2026-12-20T00:00:00.000Z' }, record(gh(2), { size: 2, checkedAt: '2026-12-20T00:00:00.000Z' })],
    archived: [record(gh(1)), record(gh(2))],
  });
  assert.equal(restoreArchived(store, archive, [gh(1), gh(2)]), 2);
  assert.deepEqual(onDisk(dir).archived, []);
  assert.deepEqual(onDisk(dir).live.sort((a, b) => a.url.localeCompare(b.url)), [record(gh(1)), record(gh(2), { size: 2, checkedAt: '2026-12-20T00:00:00.000Z' })]);
});

test('archiving a record the archive already has keeps the better one', () => {
  const { dir, store, archive } = stateWith({
    live: [{ url: gh(1), status: 'failed', lastTriedAt: '2026-12-20T00:00:00.000Z', missingSince: daysAgo(31) }],
    archived: [record(gh(1))],
  });
  markAndPrune(store.facts, [], { ...OPTIONS, archive });
  store.compact();
  assert.deepEqual(onDisk(dir).archived, [record(gh(1))]);
  assert.deepEqual(onDisk(dir).live, []);
});

test('the archive is split like the store, sorted, and compacted to one line per record', () => {
  const many = Array.from({ length: 200 }, (_, i) => record(gh(i + 1), { missingSince: daysAgo(31) }));
  const { dir, store, archive } = stateWith({ live: many.slice(0, 100) });
  markAndPrune(store.facts, [], { ...OPTIONS, archive });
  for (const r of many.slice(100)) store.append(r);
  markAndPrune(store.facts, [], { ...OPTIONS, archive });
  // Published again, then gone again: still one line.
  restoreArchived(store, archive, [gh(1)]);
  store.append({ ...store.facts.get(gh(1)), missingSince: daysAgo(31) });
  markAndPrune(store.facts, [], { ...OPTIONS, archive });
  store.compact();

  const folder = join(dir, ARCHIVE_DIR);
  assert.deepEqual(readdirSync(folder).sort(), [...SHARD_FILES]);
  for (const name of SHARD_FILES) {
    const own = readFileSync(join(folder, name), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l).url);
    assert.deepEqual(own, [...own].sort(), `${name} is sorted`);
  }
  assert.equal(storeLines(folder).length, 200);
  assert.equal(storeLines(join(dir, FACTS_DIR)).length, 0);
});

test('a run stopped before the store is rewritten keeps every record', () => {
  const { dir, store, archive, open } = stateWith({ live: [record(gh(1), { missingSince: daysAgo(31) })] });
  markAndPrune(store.facts, [], { ...OPTIONS, archive });
  // Nothing compacts the store here: the run stops.
  assert.deepEqual(urls(onDisk(dir).archived), [gh(1)]);
  const next = open();
  assert.deepEqual(markAndPrune(next.store.facts, [], { ...OPTIONS, archive: next.archive }), { marked: 0, cleared: 0, archived: 1 });
  next.store.compact();
  assert.equal(storeLines(join(dir, ARCHIVE_DIR)).length, 1);
  assert.deepEqual(onDisk(dir).live, []);
});

test('a record is in the store on disk before the archive gives it up', () => {
  const { dir, store, archive } = stateWith({ archived: [record(gh(1), { missingSince: daysAgo(90) })] });
  const compact = archive.compact;
  archive.compact = () => {
    assert.deepEqual(urls(onDisk(dir).live), [gh(1)]);
    compact();
  };
  assert.equal(restoreArchived(store, archive, [gh(1)]), 1);
  assert.deepEqual(onDisk(dir).archived, []);
});

const config = validateConfig({
  aggregateURL: 'https://fastsign.dev/repo.json',
  baseURL: 'https://example.github.io/ipa-sources',
  identifierPrefix: 'io.github.example.ipa-sources',
  ipaReads: { maxPerRun: 1000, concurrency: { default: 2 }, delayMs: 0, timeoutMs: 5000, maxTries: 5, pruneAfterDays: 30 },
});
const sourcesFile = JSON.parse(readFileSync(new URL('../../sources.json', import.meta.url), 'utf8'));
const ipa = (n) => tg('token', `${n}-App.ipa`);
const entry = (n) => ({ name: `App ${n}`, bundleIdentifier: `com.example.app${n}`, version: '1.0', versionDate: '2026-12-01', downloadURL: ipa(n), size: 100 });
/** The Aggregate Repo listing the first `count` apps. */
const network = (count) => {
  const files = { [config.aggregateURL]: () => new Response(JSON.stringify({ name: 'Test', apps: Array.from({ length: count }, (_, i) => entry(i)) }), { status: 200 }) };
  for (let i = 0; i < count; i += 1) files[ipa(i)] = makeIpa({ bundleID: `com.example.app${i}`, version: '1.0', build: '1' });
  return fakeFetch(files);
};
const day = (n) => ({ config, sourcesFile, clock: fakeClock(), now: () => new Date(NOW + n * DAY) });

/**
 * Builds five apps, then three for more than the window, so two records are archived. The two Entries left before the
 * Entry archive kept them: it is removed after the first build, or their records would stay.
 */
async function archivedTwo() {
  const out = temp();
  await runBuild({ ...day(0), out, fetch: network(5) });
  rmSync(join(out, '_state', ENTRY_ARCHIVE_DIR), { recursive: true });
  await runBuild({ ...day(1), out, fetch: network(3) });
  const last = await runBuild({ ...day(32), out, fetch: network(3) });
  return { out, stateDir: join(out, '_state'), last };
}

test('the build archives unpublished records and reports the count', async () => {
  const { stateDir, last } = await archivedTwo();
  assert.equal(storeLines(join(stateDir, FACTS_DIR)).length, 3);
  assert.equal(storeLines(join(stateDir, ARCHIVE_DIR)).length, 2);
  assert.equal(last.run.pruned.archived, 2);
  assert.match(last.report, /Facts records: 0 newly without an Entry, 0 back, 2 archived after 30 days$/m);
});

test('the build takes a listed-again IPA back from the archive without reading it', async () => {
  const { out, stateDir } = await archivedTwo();
  const fetch = network(5);
  const result = await runBuild({ ...day(40), out, fetch });
  assert.equal(result.run.inspection.total, 0);
  assert.ok(!fetch.requests.some((r) => r.url.includes('/ipavault/')), 'no IPA request');
  assert.equal(storeLines(join(stateDir, FACTS_DIR)).length, 5);
  assert.equal(storeLines(join(stateDir, ARCHIVE_DIR)).length, 0);
  assert.equal(result.run.sources.reduce((sum, s) => sum + s.unverified, 0), 0);
  assert.match(result.report, /2 back \(2 from the archive\), 0 archived after 30 days/);
});

test('seed takes a listed-again IPA back from the archive without reading it', async () => {
  const { stateDir } = await archivedTwo();
  const fetch = network(5);
  const summary = await runSeed({ config, stateDir, fetch, clock: fakeClock() });
  assert.equal(summary.total, 0);
  assert.equal(summary.totals.ok, 5);
  assert.ok(!fetch.requests.some((r) => r.url.includes('/ipavault/')), 'no IPA request');
  assert.equal(storeLines(join(stateDir, ARCHIVE_DIR)).length, 0);
});

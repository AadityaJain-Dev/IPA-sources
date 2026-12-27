// The Facts key: the same file under a rotating URL token is one IPA (spec "State").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { factsKey, FactsMap, readFactsFile, markAndPrune, openFactsStore } from '../src/facts-store.js';
import { selectWork } from '../src/inspector.js';
import { mergeFacts, neverAttempted, runBuild } from '../src/pipeline.js';
import { validateConfig } from '../src/config.js';
import { renderReport } from '../src/site.js';
import { fakeFetch, fakeClock, makeIpa } from './helpers/fake-host.js';
import { storeLines } from './helpers/facts.js';

const DAY = 86_400_000;
const NOW = Date.parse('2026-12-26T03:00:00Z');
const tg = (token, file = '2166-BitChord.ipa') => `https://fastsign.dev/d/${token}/ipavault/${file}`;
const temp = () => mkdtempSync(join(tmpdir(), 'facts-key-'));

test('factsKey drops only the fastsign.dev Telegram token', () => {
  assert.equal(factsKey(tg('b3dfwmk8')), 'https://fastsign.dev/d/*/ipavault/2166-BitChord.ipa');
  assert.equal(factsKey(tg('9esg0fvt')), factsKey(tg('b3dfwmk8')));
  assert.notEqual(factsKey(tg('a', 'x.ipa')), factsKey(tg('a', 'y.ipa')));
  const other = 'https://github.com/o/r/releases/download/v1/app.ipa';
  assert.equal(factsKey(other), other);
  assert.equal(factsKey('https://repo.ballermc.com/d/abc/x.ipa'), 'https://repo.ballermc.com/d/abc/x.ipa');
});

test('FactsMap finds a record under any token', () => {
  const facts = new FactsMap();
  facts.set(tg('old'), { url: tg('old'), status: 'ok' });
  assert.equal(facts.get(tg('new')).status, 'ok');
  assert.ok(facts.has(tg('new')));
  facts.set(tg('new'), { url: tg('new'), status: 'ok', size: 1 });
  assert.equal(facts.size, 1);
  assert.equal(facts.get(tg('old')).url, tg('new'), 'the record keeps the latest URL');
});

test('reading a facts file with one file under several tokens keeps one record: ok first, then the newest', () => {
  const dir = temp();
  const path = join(dir, 'ipa-facts.jsonl');
  const lines = [
    { url: tg('t1'), status: 'ok', checkedAt: '2026-12-21T10:00:00Z', size: 1 },
    { url: tg('t2'), status: 'failed', lastTriedAt: '2026-12-22T10:00:00Z' },
    { url: tg('t3'), status: 'ok', checkedAt: '2026-12-23T10:00:00Z', size: 3 },
    { url: tg('t4'), status: 'failed', lastTriedAt: '2026-12-24T10:00:00Z' },
    { url: tg('u1', 'other.ipa'), status: 'failed', lastTriedAt: '2026-12-21T10:00:00Z' },
    { url: tg('u2', 'other.ipa'), status: 'failed', lastTriedAt: '2026-12-22T10:00:00Z', tries: 2 },
  ];
  writeFileSync(path, `${lines.map((l) => JSON.stringify(l)).join('\n')}\n`);
  const facts = readFactsFile(path);
  assert.equal(facts.size, 2);
  assert.equal(facts.get(tg('anything')).size, 3, 'the newest ok record wins over later failures');
  assert.equal(facts.get(tg('x', 'other.ipa')).tries, 2, 'otherwise the newest attempt');
});

test('compacting rewrites a token-keyed store with one line per file', () => {
  const dir = temp();
  const store = openFactsStore(join(dir, 'ipa-facts'));
  store.append({ url: tg('t1'), status: 'ok', checkedAt: '2026-12-21T10:00:00Z' });
  store.append({ url: tg('t2'), status: 'ok', checkedAt: '2026-12-22T10:00:00Z' });
  store.compact();
  assert.equal(storeLines(join(dir, 'ipa-facts')).length, 1);
});

test('selectWork and neverAttempted treat the same file under a new token as already read', () => {
  const facts = new FactsMap([[tg('old'), { url: tg('old'), status: 'ok' }]]);
  const sel = selectWork([tg('new'), tg('new', 'fresh.ipa')], facts, { now: NOW });
  assert.deepEqual(sel.work, [tg('new', 'fresh.ipa')]);
  assert.equal(sel.neverTried, 1);
  assert.deepEqual(sel.neverTriedByHost, [{ host: 'fastsign.dev', count: 1 }]);
  assert.deepEqual(neverAttempted([{ downloadURL: tg('new') }], facts), []);
});

test('mergeFacts collapses tokens too', () => {
  const merged = mergeFacts(new FactsMap([[tg('a'), { url: tg('a'), status: 'ok', checkedAt: '2026-12-21T00:00:00Z' }]]), new Map([[tg('b'), { url: tg('b'), status: 'failed', lastTriedAt: '2026-12-25T00:00:00Z' }]]));
  assert.equal(merged.size, 1);
  assert.equal(merged.get(tg('c')).status, 'ok');
});

test('markAndPrune: marks missing records, clears returning ones, archives after the grace period', () => {
  const gh = (n) => `https://github.com/o/r/releases/download/v${n}/a.ipa`;
  const facts = new FactsMap([
    [gh(1), { url: gh(1), status: 'ok' }],
    [gh(2), { url: gh(2), status: 'ok', missingSince: new Date(NOW - 5 * DAY).toISOString() }],
    [gh(3), { url: gh(3), status: 'ok', missingSince: new Date(NOW - 31 * DAY).toISOString() }],
    [gh(4), { url: gh(4), status: 'ok', missingSince: new Date(NOW - 29 * DAY).toISOString() }],
    [tg('old'), { url: tg('old'), status: 'ok' }],
  ]);
  const archive = openFactsStore(join(temp(), 'ipa-facts-archive'));
  const options = { now: NOW, pruneAfterDays: 30, archive };
  const counts = markAndPrune(facts, [gh(2), tg('new')], options);
  assert.deepEqual(counts, { marked: 1, cleared: 1, archived: 1 });
  assert.equal(facts.get(gh(1)).missingSince, new Date(NOW).toISOString());
  assert.equal(facts.get(gh(2)).missingSince, undefined, 'back in the Aggregate Repo');
  assert.equal(facts.has(gh(3)), false, 'missing for 31 days');
  assert.ok(facts.has(gh(4)), 'missing for 29 days stays');
  assert.equal(facts.get(tg('new')).status, 'ok', 'a token change alone is not "missing"');
  assert.equal(facts.get(tg('new')).missingSince, undefined);
  assert.deepEqual(markAndPrune(facts, [gh(2), tg('new')], options), { marked: 0, cleared: 0, archived: 0 }, 'a second pass changes nothing');
});

const config = validateConfig({
  aggregateURL: 'https://fastsign.dev/repo.json',
  baseURL: 'https://example.github.io/ipa-sources',
  identifierPrefix: 'io.github.example.ipa-sources',
  ipaReads: { maxPerRun: 1000, concurrency: { default: 2 }, delayMs: 0, timeoutMs: 5000, maxTries: 5, pruneAfterDays: 30 },
});
const sourcesFile = JSON.parse(readFileSync(new URL('../sources.json', import.meta.url), 'utf8'));
const entry = (token, n) => ({ name: `App ${n}`, bundleIdentifier: `com.example.app${n}`, version: '1.0', versionDate: '2026-12-01', downloadURL: tg(token, `${n}-App.ipa`), size: 100 });
const aggregate = (token, count) => JSON.stringify({ name: 'Test', apps: Array.from({ length: count }, (_, i) => entry(token, i)) });
const network = (token, count) => {
  const files = { [config.aggregateURL]: () => new Response(aggregate(token, count), { status: 200 }) };
  for (let i = 0; i < count; i += 1) files[tg(token, `${i}-App.ipa`)] = makeIpa({ bundleID: `com.example.app${i}`, version: '1.0', build: '1' });
  return fakeFetch(files);
};

test('regression: a rotated token makes no IPA "never tried" again, and the report stays quiet', async () => {
  const out = temp();
  const day = (n) => ({ config, out, sourcesFile, clock: fakeClock(), now: () => new Date(NOW + n * DAY) });
  const first = await runBuild({ ...day(0), fetch: network('tokenone', 30) });
  assert.equal(first.run.inspection.ok, 30);
  const second = await runBuild({ ...day(1), fetch: network('tokentwo', 30) });
  assert.equal(second.run.inspection.neverTried, 0);
  assert.equal(second.run.inspection.total, 0, 'nothing is read again');
  assert.doesNotMatch(second.report, /Unusually many/);
  const lines = storeLines(join(out, '_state', 'ipa-facts'));
  assert.equal(lines.length, 30, 'one record per file, not one per token');
});

test('the report names the hosts of new IPAs and warns when most URLs are new', () => {
  const run = { generatedAt: 'x', entryCount: 3, sources: [], inspection: { neverTried: 50, urlCount: 100, neverTriedByHost: [{ host: 'fastsign.dev', count: 48 }, { host: 'github.com', count: 2 }] } };
  const report = renderReport(run);
  assert.match(report, /Never tried, by host: fastsign\.dev 48, github\.com 2/);
  assert.match(report, /Unusually many new IPA URLs: 50 of 100/);
  assert.doesNotMatch(renderReport({ ...run, inspection: { ...run.inspection, neverTried: 2, neverTriedByHost: [{ host: 'github.com', count: 2 }] } }), /Unusually many/);
});

test('regression: records of IPAs gone from the Aggregate Repo are kept 30 days, then archived', async () => {
  const out = temp();
  const day = (n) => ({ config, out, sourcesFile, clock: fakeClock(), now: () => new Date(NOW + n * DAY) });
  await runBuild({ ...day(0), fetch: network('tokenone', 5) });
  await runBuild({ ...day(1), fetch: network('tokenone', 3) });
  const read = () => storeLines(join(out, '_state', 'ipa-facts')).map((l) => JSON.parse(l));
  assert.equal(read().length, 5);
  assert.equal(read().filter((r) => r.missingSince).length, 2);
  await runBuild({ ...day(20), fetch: network('tokenone', 3) });
  assert.equal(read().length, 5, 'still within the grace period');
  const last = await runBuild({ ...day(32), fetch: network('tokenone', 3) });
  assert.equal(read().length, 3);
  assert.equal(last.run.pruned.archived, 2);
  assert.match(last.report, /2 archived after 30 days/);
});

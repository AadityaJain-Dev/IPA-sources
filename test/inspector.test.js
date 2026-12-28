import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { validateConfig } from '../src/config.js';
import { openFactsStore, readFacts, compactFactsFile } from '../src/facts-store.js';
import { storeLines } from './helpers/facts.js';
import { createIpaReader } from '../src/ipa-reader.js';
import { inspect, selectWork, failureRecord, hostKey, unreachableHosts } from '../src/inspector.js';
import { fakeFetch, fakeClock, makeIpa } from './helpers/fake-host.js';

const config = validateConfig({
  aggregateURL: 'https://fastsign.dev/repo.json',
  baseURL: 'https://example.github.io/x',
  identifierPrefix: 'io.github.example.x',
  ipaReads: { maxPerRun: 1000, concurrency: { 'github.com': 3, default: 2 }, delayMs: 10, timeoutMs: 1000, maxTries: 3 },
});

const tempFile = () => join(mkdtempSync(join(tmpdir(), 'ipa-facts-')), 'ipa-facts.jsonl');
const tempStore = () => join(mkdtempSync(join(tmpdir(), 'ipa-facts-')), 'ipa-facts');
const gh = (n) => `https://github.com/o/r/releases/download/v${n}/App${n}.ipa`;
const other = (n) => `https://files.example.com/App${n}.ipa`;

function setup(files, { path = tempStore(), clock = fakeClock() } = {}) {
  const fetch = fakeFetch(files);
  const store = openFactsStore(path);
  const readIpa = createIpaReader({ fetch, now: clock.now });
  return { fetch, store, clock, path, run: (urls, options = {}) => inspect(urls, { store, readIpa, config, clock, ...options }) };
}

test('reads every IPA and stores one line per URL', async () => {
  const urls = [gh(1), gh(2), other(1)];
  const { store, path, run } = setup(Object.fromEntries(urls.map((u, i) => [u, makeIpa({ version: `1.${i}` })])));
  const summary = await run(urls);
  assert.equal(summary.ok, 3);
  assert.equal(summary.stoppedReason, null);
  assert.equal(store.facts.get(gh(2)).version, '1.1');
  assert.equal(storeLines(path).length, 3);
});

test('resumes: URLs already ok or unreadable are not fetched again', async () => {
  const path = tempStore();
  writeFileSync(`${path}.jsonl`, `${JSON.stringify({ url: gh(1), status: 'ok', bundleID: 'a.b' })}\n${JSON.stringify({ url: gh(2), status: 'unreadable', reason: 'x', tries: 3, lastTriedAt: '2026-12-21T00:00:00Z', nextTryAt: '2026-12-28T00:00:00Z' })}\n{"url":"broken half-writ`);
  const { fetch, run } = setup({ [gh(1)]: makeIpa(), [gh(2)]: makeIpa(), [gh(3)]: makeIpa() }, { path });
  const summary = await run([gh(1), gh(2), gh(3)]);
  assert.equal(summary.total, 1);
  assert.deepEqual([...new Set(fetch.requests.map((r) => r.url))], [gh(3)]);
  assert.equal(readFacts(path).size, 3, 'the broken line is ignored and the new record lands on its own line');
});

test('a broken file is recorded as failed, retried days later, then unreadable', async () => {
  const now = Date.parse('2026-12-22T00:00:00Z');
  const first = failureRecord(gh(1), 'Not a zip', undefined, { now, maxTries: 3 });
  assert.equal(first.status, 'failed');
  assert.equal(first.nextTryAt, '2026-12-23T00:00:00.000Z');
  const second = failureRecord(gh(1), 'Not a zip', first, { now, maxTries: 3 });
  assert.equal(second.nextTryAt, '2026-12-24T00:00:00.000Z');
  const third = failureRecord(gh(1), 'Not a zip', second, { now, maxTries: 3, recheckAfterDays: 7 });
  assert.equal(third.status, 'unreadable');
  assert.equal(third.nextTryAt, '2026-12-29T00:00:00.000Z', 'rechecked a week later');
  const recheck = failureRecord(gh(1), 'Not a zip', third, { now: now + 7 * 86_400_000, maxTries: 3, recheckAfterDays: 7 });
  assert.equal(recheck.status, 'unreadable', 'a failed recheck stays unreadable');
  assert.equal(recheck.nextTryAt, '2027-01-05T00:00:00.000Z');

  const { store, clock, run } = setup({ [gh(1)]: Buffer.alloc(100, 1) });
  const summary = await run([gh(1)]);
  assert.equal(summary.failed, 1);
  assert.equal(store.facts.get(gh(1)).tries, 1);
  assert.equal((await run([gh(1)])).total, 0, 'not retried before nextTryAt');
  clock.t += 2 * 24 * 3600 * 1000;
  assert.equal((await run([gh(1)])).failed, 1);
  assert.equal(store.facts.get(gh(1)).tries, 2);
});

test('selectWork puts never-tried URLs first and respects the budget', () => {
  const facts = new Map([[gh(1), { url: gh(1), status: 'failed', tries: 1, nextTryAt: '2026-01-01T00:00:00Z' }]]);
  const { work, overBudget } = selectWork([gh(1), gh(2), gh(3), gh(2)], facts, { now: Date.parse('2026-12-22T00:00:00Z'), budget: 2 });
  assert.deepEqual(work, [gh(2), gh(3)]);
  assert.equal(overBudget, 1);
});

test('the per-run budget limits how many IPAs are read', async () => {
  const urls = [1, 2, 3, 4, 5].map(gh);
  const { run } = setup(Object.fromEntries(urls.map((u) => [u, makeIpa()])));
  const summary = await run(urls, { budget: 2 });
  assert.equal(summary.ok, 2);
  assert.equal(summary.overBudget, 3);
});

test('a 429 pauses only that host, honouring Retry-After, then continues', async () => {
  let refusals = 0;
  const ipa = makeIpa();
  const files = {
    [other(1)]: (r) => (refusals++ < 2 ? new Response('', { status: 429, headers: { 'retry-after': '90' } }) : r.serve(ipa)),
    [gh(1)]: ipa,
  };
  const messages = [];
  const { clock, run } = setup(files);
  const start = clock.t;
  const summary = await run([other(1), gh(1)], { log: (m) => messages.push(m) });
  assert.equal(summary.ok, 2);
  assert.ok(messages.some((m) => /Pausing files\.example\.com for 90 s/.test(m)));
  assert.ok(clock.t - start >= 180_000, 'waited out both Retry-After pauses');
});

test('a host still failing after giveUpAfterMinutes is skipped for the run; others finish', async () => {
  const files = { [other(1)]: () => new Response('', { status: 503 }), [other(2)]: () => new Response('', { status: 503 }), [gh(1)]: makeIpa() };
  const { store, clock, run } = setup(files);
  const start = clock.t;
  const summary = await run([other(1), other(2), gh(1)]);
  assert.equal(summary.ok, 1);
  assert.deepEqual(summary.skippedHosts.map((h) => [h.host, h.notRead]), [['files.example.com', 2]]);
  assert.equal(store.facts.has(other(1)), false, 'not blamed on the file');
  assert.ok(clock.t - start >= 60 * 60_000);
});

test('no internet: retries every minute, then stops cleanly after 15 minutes without blaming files', async () => {
  const down = async () => { throw new TypeError('fetch failed', { cause: { code: 'ENOTFOUND' } }); };
  const clock = fakeClock();
  const store = openFactsStore(tempStore());
  const readIpa = createIpaReader({ fetch: down, now: clock.now });
  const messages = [];
  const start = clock.t;
  const summary = await inspect([gh(1), gh(2), other(1)], { store, readIpa, config, clock, log: (m) => messages.push(m) });
  assert.equal(summary.stoppedReason, 'offline');
  assert.equal(store.facts.size, 0);
  assert.equal(summary.notAttempted, 3);
  const minutes = (clock.t - start) / 60_000;
  assert.ok(minutes >= 15 && minutes < 20, `stopped after ${minutes} min`);
  assert.ok(messages.some((m) => /internet looks down/.test(m)));
});

test('graceful stop: in-flight reads finish and are saved, nothing new starts', async () => {
  const controller = new AbortController();
  const ipa = makeIpa();
  const urls = [1, 2, 3, 4, 5, 6].map(other);
  const files = Object.fromEntries(urls.map((u) => [u, (r) => { if (r.method === 'HEAD') controller.abort(); return r.serve(ipa); }]));
  const { fetch, store, run } = setup(files);
  const summary = await run(urls, { stopSignal: controller.signal });
  const started = new Set(fetch.requests.map((r) => r.url));
  assert.equal(summary.stoppedReason, 'interrupted');
  assert.ok(started.size >= 1 && started.size < urls.length, 'stopped starting new reads');
  assert.equal(store.facts.size, started.size, 'every read that started was finished and saved');
  assert.equal(summary.ok, started.size);
});

test('compaction keeps the latest record per URL, sorted by URL', () => {
  const path = tempFile();
  writeFileSync(path, '');
  appendFileSync(path, `${JSON.stringify({ url: 'https://b', status: 'failed', tries: 1 })}\n`);
  appendFileSync(path, `${JSON.stringify({ url: 'https://a', status: 'ok' })}\n`);
  appendFileSync(path, `${JSON.stringify({ url: 'https://b', status: 'ok' })}\nnot json\n`);
  compactFactsFile(path);
  assert.equal(readFileSync(path, 'utf8'), '{"url":"https://a","status":"ok"}\n{"url":"https://b","status":"ok"}\n');
});

test('hostKey groups by hostname without www', () => {
  assert.equal(hostKey('https://www.GitHub.com/a'), 'github.com');
  assert.equal(hostKey('nope'), 'invalid');
});

test('selectWork: unreadable URLs come back for their weekly recheck, after new work', () => {
  const now = Date.parse('2026-12-22T00:00:00Z');
  const facts = new Map([
    [gh(1), { url: gh(1), status: 'unreadable', tries: 3, nextTryAt: '2026-12-21T00:00:00Z' }],
    [gh(2), { url: gh(2), status: 'unreadable', tries: 3, nextTryAt: '2026-12-25T00:00:00Z' }],
    [gh(3), { url: gh(3), status: 'unreadable', tries: 5, lastTriedAt: '2026-12-01T00:00:00Z' }],
  ]);
  const selection = selectWork([gh(1), gh(2), gh(3), gh(4)], facts, { now });
  assert.deepEqual(selection.work, [gh(4), gh(1), gh(3)]);
  assert.equal(selection.dueRechecks, 2);
  assert.equal(selection.waitingRechecks, 1);
});

test('selectWork holds back URLs on unreachable hosts and counts them', () => {
  const selection = selectWork([gh(1), gh(2), other(1)], new Map(), { now: 0, skipHosts: new Set(['github.com']) });
  assert.deepEqual(selection.work, [other(1)]);
  assert.deepEqual([...selection.heldByHost], [['github.com', 2]]);
});

const timesOut = async () => { throw new TypeError('fetch failed', { cause: { code: 'UND_ERR_CONNECT_TIMEOUT' } }); };

test('a host that never answers while the internet works is unreachable for a week; its files are not blamed', async () => {
  const files = { [gh(1)]: timesOut, [gh(2)]: timesOut, [other(1)]: makeIpa() };
  const { store, clock, run } = setup(files);
  const hostState = new Map();
  const messages = [];
  const summary = await run([gh(1), gh(2), other(1)], { hostState, checkInternet: async () => true, log: (m) => messages.push(m) });
  assert.equal(summary.ok, 1);
  assert.equal(summary.stoppedReason, null);
  assert.equal(store.facts.has(gh(1)), false, 'not blamed on the file');
  assert.deepEqual(summary.unreachableHosts.map((h) => [h.host, h.notRead, h.markedThisRun]), [['github.com', 2, true]]);
  const record = hostState.get('github.com');
  assert.equal(Date.parse(record.nextCheckAt) - clock.t, 7 * 86_400_000);
  assert.ok(messages.some((m) => /github\.com is unreachable from here/.test(m)));

  const later = await run([gh(1), gh(2), other(1)], { hostState, checkInternet: async () => true });
  assert.equal(later.total, 0, 'skipped until the recheck');
  assert.deepEqual(later.unreachableHosts.map((h) => [h.host, h.notRead, h.markedThisRun]), [['github.com', 2, false]]);
  assert.equal(unreachableHosts(hostState, clock.t + 8 * 86_400_000).size, 0);
});

test('an unreachable host that answers at its weekly recheck is cleared', async () => {
  const { clock, run } = setup({ [gh(1)]: makeIpa() });
  const hostState = new Map([['github.com', { reason: 'x', since: '2026-12-01T00:00:00Z', nextCheckAt: new Date(clock.t - 1).toISOString() }]]);
  const summary = await run([gh(1)], { hostState });
  assert.equal(summary.ok, 1);
  assert.equal(hostState.size, 0);
});

test('a host is not marked unreachable when the internet itself is down', async () => {
  const clock = fakeClock();
  const store = openFactsStore(tempStore());
  const readIpa = createIpaReader({ fetch: timesOut, now: clock.now });
  const hostState = new Map();
  const summary = await inspect([gh(1)], { store, readIpa, config, clock, hostState, checkInternet: async () => false });
  assert.equal(summary.stoppedReason, 'offline');
  assert.equal(hostState.size, 0);
});

const oneAtATime = validateConfig({ ...config, ipaReads: { ...config.ipaReads, concurrency: { default: 1 } } });

test('a host that answered this run and then stops answering is skipped for the run only, not for a week', async () => {
  const urls = [gh(1), gh(2), gh(3), other(1)];
  let down = true; // for gh(2) and gh(3), after gh(1) was read
  const ipa = makeIpa();
  const flaky = (r) => (down ? timesOut() : r.serve(ipa));
  const { fetch, store, run } = setup({ [gh(1)]: ipa, [gh(2)]: flaky, [gh(3)]: flaky, [other(1)]: ipa });
  const hostState = new Map();
  const messages = [];
  const options = { config: oneAtATime, hostState, checkInternet: async () => true };
  const summary = await run(urls, { ...options, log: (m) => messages.push(m) });
  assert.equal(summary.ok, 2);
  assert.equal(summary.stoppedReason, null);
  assert.equal(fetch.requests.filter((r) => r.url === gh(2)).length, 3, 'hostBackoff.unreachableAfterTries');
  assert.equal(store.facts.has(gh(2)), false, 'not blamed on the file');
  assert.deepEqual(summary.skippedHosts.map((h) => [h.host, h.notRead]), [['github.com', 2]]);
  assert.match(summary.skippedHosts[0].reason, /UND_ERR_CONNECT_TIMEOUT/);
  assert.deepEqual(summary.unreachableHosts, []);
  assert.equal(hostState.size, 0, 'nothing for hosts.json');
  assert.ok(messages.some((m) => /^Skipping github\.com for the rest of this run/.test(m)), messages.join('\n'));

  down = false;
  const later = await run(urls, options);
  assert.equal(later.ok, 2, 'the next run asks the host as usual');
  assert.deepEqual(later.unreachableHosts, []);
});

test('a host that answered this run is not skipped when the internet itself is down', async () => {
  let down = false;
  const fetch = fakeFetch({ [gh(1)]: (r) => (down ? timesOut() : r.serve(makeIpa())), [gh(2)]: () => { down = true; return timesOut(); } });
  const clock = fakeClock();
  const summary = await inspect([gh(1), gh(2)], { store: openFactsStore(tempStore()), readIpa: createIpaReader({ fetch, now: clock.now }), config: oneAtATime, clock, checkInternet: async () => false });
  assert.equal(summary.ok, 1);
  assert.equal(summary.stoppedReason, 'offline');
  assert.deepEqual(summary.skippedHosts, []);
});

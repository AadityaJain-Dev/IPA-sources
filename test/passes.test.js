// The distinct-key pass runner (src/passes.js), driven by a fake pass: one record per distinct library name.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { validateConfig } from '../src/config.js';
import { runPasses } from '../src/passes.js';
import { openPassStore, readPassStore } from '../src/pass-store.js';
import { createIpaReader } from '../src/ipa-reader.js';
import { createHostRules } from '../src/polite-fetch.js';
import { fakeFetch, fakeClock, makeIpa, serve } from './helpers/fake-host.js';

const config = (maxPerRun = 100, ipaReads = {}) =>
  validateConfig({
    aggregateURL: 'https://fastsign.dev/repo.json',
    baseURL: 'https://example.github.io/x',
    identifierPrefix: 'io.github.example.x',
    ipaReads: { concurrency: { default: 2 }, delayMs: 10, timeoutMs: 1000, maxTries: 3, ...ipaReads },
    passes: { fake: { maxPerRun } },
  });

const temp = () => mkdtempSync(join(tmpdir(), 'passes-'));
const url = (n, host = 'files.example.com') => `https://${host}/App${n}.ipa`;

/** A pass over library names: reads the library file and keeps its text. */
const fakePass = (extra = {}) => ({
  name: 'fake',
  store: 'fake.jsonl',
  keys: (builds) => builds.flatMap(({ url, facts }) => facts.libraries.map((name) => ({ key: name, url, path: `Frameworks/${name}` }))),
  read: async (item, { readFile }) => ({ text: (await readFile(item.path)).toString() }),
  ...extra,
});

/** `ipas`: { url: [library names] }. Returns { run, builds, fetch, clock, stateDir, records }. */
function setup(ipas, { files = {}, stateDir = temp(), clock = fakeClock(), maxPerRun, ipaReads } = {}) {
  const fetch = fakeFetch({ ...Object.fromEntries(Object.entries(ipas).map(([u, libraries]) => [u, makeIpa({ libraries })])), ...files });
  const builds = Object.entries(ipas).map(([u, libraries]) => ({ url: u, facts: { libraries } }));
  const readIpa = createIpaReader({ fetch, now: clock.now });
  const cfg = config(maxPerRun, ipaReads);
  const run = (passes = [fakePass()], options = {}) => runPasses(passes, { builds, stateDir, config: cfg, readIpa, clock, ...options });
  return { run, builds, fetch, clock, stateDir, records: (name = 'fake.jsonl') => readPassStore(join(stateDir, name)) };
}

const lines = (path) => readFileSync(path, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
const heads = (fetch, u) => fetch.requests.filter((r) => r.method === 'HEAD' && r.url === u).length;

test('each distinct key is read once, and each IPA is opened once for all its keys', async () => {
  const { run, records, fetch, clock } = setup({ [url(1)]: ['a.dylib', 'b.dylib'], [url(2)]: ['b.dylib', 'c.dylib'] });
  const result = await run();
  assert.equal(result.stoppedReason, null);
  const [summary] = result.passes;
  assert.deepEqual([summary.name, summary.keys, summary.total, summary.ok], ['fake', 3, 3, 3]);
  assert.deepEqual([...records().keys()].sort(), ['a.dylib', 'b.dylib', 'c.dylib']);
  assert.deepEqual(records().get('a.dylib'), { key: 'a.dylib', status: 'ok', checkedAt: records().get('a.dylib').checkedAt, text: 'lib' });
  assert.ok(Date.parse(records().get('a.dylib').checkedAt) >= Date.parse('2026-12-22T00:00:00Z'));
  assert.ok(Date.parse(records().get('a.dylib').checkedAt) <= clock.t);
  assert.equal(heads(fetch, url(1)), 1);
  assert.equal(heads(fetch, url(2)), 1);
});

test('a second run reads nothing: keys with a record are done', async () => {
  const { run, fetch } = setup({ [url(1)]: ['a.dylib'] });
  await run();
  const before = fetch.requests.length;
  const [summary] = (await run()).passes;
  assert.deepEqual([summary.keys, summary.total], [1, 0]);
  assert.equal(fetch.requests.length, before);
});

test('the budget limits the keys read per run, and the next run goes on from there', async () => {
  const { run, records } = setup({ [url(1)]: ['a.dylib', 'b.dylib', 'c.dylib'] }, { maxPerRun: 2 });
  const [first] = (await run()).passes;
  assert.deepEqual([first.total, first.overBudget], [2, 1]);
  assert.equal(records().size, 2);
  const [second] = (await run()).passes;
  assert.deepEqual([second.total, second.overBudget], [1, 0]);
  assert.equal(records().size, 3);
});

test('a budget of 0 reads nothing, and unlimited (the seed) ignores the budget', async () => {
  const { run, records, fetch } = setup({ [url(1)]: ['a.dylib', 'b.dylib'] }, { maxPerRun: 0 });
  const [none] = (await run()).passes;
  assert.deepEqual([none.total, none.overBudget], [0, 2]);
  assert.equal(fetch.requests.length, 0);
  await run(undefined, { unlimited: true });
  assert.equal(records().size, 2);
});

test('a pass without a budget in config.passes is a mistake, not a silent no-op', async () => {
  const { run } = setup({ [url(1)]: ['a.dylib'] });
  await assert.rejects(run([fakePass({ name: 'nobody' })]), /config\.passes\.nobody/);
});

test('a failed read is retried after 1 then 2 days, then weekly, and never blocks the other keys', async () => {
  const day = 24 * 3600 * 1000;
  let broken = true;
  const pass = fakePass({
    read: async (item) => {
      if (item.key === 'bad.dylib' && broken) throw new Error('broken plist');
      return {};
    },
  });
  const { run, records, clock } = setup({ [url(1)]: ['bad.dylib', 'good.dylib'] });
  const count = async () => (await run([pass])).passes[0].total;

  assert.equal(await count(), 2);
  let record = records().get('bad.dylib');
  assert.deepEqual([record.status, record.tries, record.reason], ['failed', 1, 'Unexpected error: broken plist']);
  assert.equal(record.checkedAt, record.lastTriedAt);
  assert.equal(Date.parse(record.nextTryAt) - Date.parse(record.lastTriedAt), day);
  assert.equal(records().get('good.dylib').status, 'ok');

  assert.equal(await count(), 0, 'not before its retry time');
  clock.t += day + 1000;
  assert.equal(await count(), 1);
  assert.equal(records().get('bad.dylib').tries, 2);
  clock.t += 2 * day + 1000;
  assert.equal(await count(), 1);
  record = records().get('bad.dylib');
  assert.deepEqual([record.status, record.tries], ['unreadable', 3]);
  assert.equal(await count(), 0);
  clock.t += 7 * day + 1000;
  broken = false;
  assert.equal(await count(), 1);
  assert.deepEqual(Object.keys(records().get('bad.dylib')).sort(), ['checkedAt', 'key', 'status']);
});

test('a retry reads from the next IPA that holds the key', async () => {
  const dead = url(1);
  const { run, records, clock } = setup({ [dead]: ['a.dylib'], [url(2)]: ['a.dylib'] }, { files: { [dead]: () => new Response('gone', { status: 404 }) } });
  await run();
  assert.equal(records().get('a.dylib').status, 'failed');
  assert.equal(records().get('a.dylib').url, dead);
  clock.t += 25 * 3600 * 1000;
  await run();
  assert.equal(records().get('a.dylib').status, 'ok');
});

test('a dead IPA is asked once, however many keys would have been read from it', async () => {
  const { run, records, fetch } = setup({ [url(1)]: ['a.dylib', 'b.dylib', 'c.dylib'] }, { files: { [url(1)]: () => new Response('gone', { status: 404 }) } });
  const [summary] = (await run()).passes;
  assert.equal(summary.failed, 3);
  assert.equal(records().size, 3);
  assert.equal(heads(fetch, url(1)), 1);
});

test('a path inside the app that is not in the zip fails that key only', async () => {
  const pass = fakePass({ read: async (item, { readFile }) => ({ text: (await readFile(item.key === 'a.dylib' ? 'Frameworks/nothing' : item.path)).toString() }) });
  const { run, records } = setup({ [url(1)]: ['a.dylib', 'b.dylib'] });
  await run([pass]);
  assert.equal(records().get('a.dylib').status, 'failed');
  assert.match(records().get('a.dylib').reason, /not in the zip/);
  assert.equal(records().get('b.dylib').status, 'ok');
});

test('a run interrupted part way resumes with the rest', async () => {
  const stop = new AbortController();
  const stopping = fakePass({
    read: async () => {
      stop.abort();
      return {};
    },
  });
  const { run, records } = setup({ [url(1)]: ['a.dylib', 'b.dylib', 'c.dylib'] }, { ipaReads: { concurrency: { default: 1 } } });
  const result = await run([stopping, fakePass({ name: 'fake', store: 'other.jsonl' })], { stopSignal: stop.signal });
  assert.equal(result.stoppedReason, 'interrupted');
  assert.equal(result.passes.length, 1, 'no further pass starts');
  assert.deepEqual([result.passes[0].done, result.passes[0].notAttempted], [1, 2]);
  assert.equal(records().size, 1);
  const [rest] = (await run()).passes;
  assert.equal(rest.total, 2);
});

test('a record appended before a crash is not read again, and compacting leaves one sorted line per key', async () => {
  const stateDir = temp();
  const path = join(stateDir, 'fake.jsonl');
  writeFileSync(path, `${JSON.stringify({ key: 'b.dylib', status: 'ok', checkedAt: '2026-12-01T00:00:00.000Z', text: 'old' })}\n{"key":"a.dy`);
  const { run } = setup({ [url(1)]: ['c.dylib', 'b.dylib', 'a.dylib'] }, { stateDir });
  const [summary] = (await run()).passes;
  assert.equal(summary.total, 2);
  assert.deepEqual(lines(path).map((r) => r.key), ['a.dylib', 'b.dylib', 'c.dylib']);
  assert.equal(lines(path)[1].text, 'old');
});

test('a .json store holds one object keyed by key, and survives a crash before compacting', async () => {
  const pass = fakePass({ store: 'fake.json' });
  const { run, stateDir } = setup({ [url(1)]: ['b.dylib', 'a.dylib'] });
  await run([pass]);
  const path = join(stateDir, 'fake.json');
  const written = JSON.parse(readFileSync(path, 'utf8'));
  assert.deepEqual(Object.keys(written), ['a.dylib', 'b.dylib']);
  assert.deepEqual(Object.keys(written['a.dylib']).sort(), ['checkedAt', 'status', 'text']);
  assert.ok(!existsSync(`${path}.journal`));

  const store = openPassStore(path);
  store.append({ key: 'c.dylib', status: 'ok', checkedAt: '2026-12-27T00:00:00.000Z' });
  appendFileSync(`${path}.journal`, '{"key":"d.dy');
  assert.deepEqual([...readPassStore(path).keys()].sort(), ['a.dylib', 'b.dylib', 'c.dylib'], 'readers see the journal');
  openPassStore(path);
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(path, 'utf8'))), ['a.dylib', 'b.dylib', 'c.dylib'], 'the next open folds it in');
  assert.ok(!existsSync(`${path}.journal`));
});

test('a host that rate limits is paused and then read, without blaming the key', async () => {
  let refused = 0;
  const limited = url(1);
  const ipa = makeIpa({ libraries: ['a.dylib'] });
  const { run, records, clock } = setup(
    { [limited]: ['a.dylib'] },
    { files: { [limited]: ({ method, range }) => (refused++ === 0 ? new Response('slow down', { status: 429, headers: { 'retry-after': '120' } }) : serve(ipa, method, range)) } },
  );
  const started = clock.t;
  const [summary] = (await run()).passes;
  assert.deepEqual([summary.ok, summary.failed], [1, 0]);
  assert.ok(clock.t - started >= 120_000);
  assert.equal(records().get('a.dylib').status, 'ok');
});

test('the pauses are shared with whoever else uses the rules', async () => {
  const clock = fakeClock();
  const rules = createHostRules({ config: config(), clock });
  const host = rules.host('files.example.com');
  host.pausedUntil = clock.t + 60_000;
  const { run } = setup({ [url(1)]: ['a.dylib'] }, { clock });
  const started = clock.t;
  await run(undefined, { rules });
  assert.ok(clock.t - started >= 60_000);
});

test('an unreachable host is held back, and a key another host holds is read from there', async () => {
  const gone = url(1, 'gone.example.com');
  const clock = fakeClock();
  const hostState = new Map([['gone.example.com', { reason: 'x', since: '2026-12-21T00:00:00.000Z', nextCheckAt: '2026-12-29T00:00:00.000Z' }]]);
  const rules = createHostRules({ config: config(), clock, hostState });
  const { run, records, fetch } = setup({ [gone]: ['a.dylib', 'b.dylib'], [url(2)]: ['b.dylib'] }, { clock });
  const [summary] = (await run(undefined, { rules })).passes;
  assert.deepEqual([summary.total, summary.held, summary.ok], [1, 1, 1]);
  assert.deepEqual([...records().keys()], ['b.dylib']);
  assert.equal(heads(fetch, gone), 0);
});

test('with the internet down the passes stop, and no key is blamed', async () => {
  const down = () => {
    throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } });
  };
  const { run, records } = setup(
    { [url(1)]: ['a.dylib'], [url(2, 'b.example.com')]: ['b.dylib'] },
    { files: { [url(1)]: down, [url(2, 'b.example.com')]: down } },
  );
  const result = await run([fakePass(), fakePass({ store: 'other.jsonl' })]);
  assert.equal(result.stoppedReason, 'offline');
  assert.equal(result.passes.length, 1);
  assert.equal(records().size, 0);
});

test('a stale record is read again; if that fails the old data stays and the retry waits', async () => {
  const day = 24 * 3600 * 1000;
  let fails = true;
  const pass = fakePass({
    stale: (record, item) => record.from !== item.url,
    read: async (item) => {
      if (fails) throw new Error('no');
      return { from: item.url };
    },
  });
  const stateDir = temp();
  writeFileSync(join(stateDir, 'fake.jsonl'), `${JSON.stringify({ key: 'a.dylib', status: 'ok', checkedAt: '2026-12-01T00:00:00.000Z', from: 'old' })}\n`);
  const { run, records, clock } = setup({ [url(1)]: ['a.dylib'] }, { stateDir });

  const [first] = (await run([pass])).passes;
  assert.deepEqual([first.total, first.failed], [1, 1]);
  let record = records().get('a.dylib');
  assert.deepEqual([record.status, record.from, record.tries, record.checkedAt], ['ok', 'old', 1, '2026-12-01T00:00:00.000Z']);
  assert.equal((await run([pass])).passes[0].total, 0);

  clock.t += day + 1000;
  fails = false;
  await run([pass]);
  record = records().get('a.dylib');
  assert.deepEqual([record.from, record.tries], [url(1), undefined]);
  assert.equal((await run([pass])).passes[0].total, 0);
});

test('progress is reported under the pass name', async () => {
  const seen = [];
  const { run } = setup({ [url(1)]: ['a.dylib'] });
  await run(undefined, { onProgress: (p) => seen.push([p.label, p.done, p.total]) });
  assert.deepEqual(seen, [['fake', 0, 1], ['fake', 1, 1]]);
});

test('a host that stops answering mid-pass is skipped for the run; its keys wait for the next one, unblamed', async () => {
  const timesOut = () => {
    throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'UND_ERR_CONNECT_TIMEOUT' } });
  };
  const ipas = { [url(1)]: ['a.dylib'], [url(2)]: ['b.dylib', 'c.dylib'] };
  const hostState = new Map();
  const { run, records, stateDir } = setup(ipas, { files: { [url(2)]: timesOut }, ipaReads: { concurrency: { default: 1 } } });
  const [summary] = (await run(undefined, { hostState, checkInternet: async () => true })).passes;
  assert.deepEqual([summary.ok, summary.failed, summary.unreadable, summary.notAttempted], [1, 0, 0, 2]);
  assert.deepEqual(summary.skippedHosts.map((h) => [h.host, h.notRead]), [['files.example.com', 2]]);
  assert.deepEqual(summary.unreachableHosts, []);
  assert.equal(hostState.size, 0);
  assert.deepEqual([...records().keys()], ['a.dylib']);

  const [next] = (await setup(ipas, { stateDir }).run(undefined, { hostState })).passes;
  assert.deepEqual([next.total, next.ok], [2, 2]);
});

// Per-input failures and upstreams.json (spec "Pipeline"): the sanity check per input, and the record each run keeps.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { collect, readUpstreams, writeUpstreams } from '../src/collect.js';
import { AggregateError } from '../src/aggregate.js';
import { MERGE_RULES, STATE_FILES } from '../src/state-files.js';

const config = { minEntryRatio: 0.5 };
const items = (n) => Array.from({ length: n }, (_, i) => ({ name: `e${i}`, downloadURL: `https://example.com/${i}.ipa` }));
const fake = (id, result) => ({ id, collect: async () => [{ input: id, ...result }] });
const before = { lastGoodRead: '2026-12-01', count: 20, http: { etag: '"old"' } };
const run = (collector, saved = {}) => collect([collector], { config }, { saved, date: '2026-12-28' });

test('a good read is recorded with its date, its count and the http the Collector returns', async () => {
  const { upstreams, failed } = await run(fake('feed:x', { entries: items(3), http: { etag: '"new"', lastModified: 'Mon', url: 'https://secret.example' } }), { 'feed:x': before });
  assert.deepEqual(failed, [{ input: 'feed:x', error: 'it has 3 Entries, fewer than 0.5 of the previous 20', lastGoodRead: '2026-12-01' }]);
  assert.deepEqual(upstreams, { 'feed:x': before });

  const good = await run(fake('feed:x', { entries: items(10), http: { etag: '"new"', lastModified: 'Mon', url: 'https://secret.example' } }), { 'feed:x': before });
  assert.deepEqual(good.upstreams, { 'feed:x': { lastGoodRead: '2026-12-28', count: 10, http: { etag: '"new"', lastModified: 'Mon' } } });
  assert.deepEqual(good.failed, []);
});

test('a Collector gets its input\'s saved http as ctx.state.http, an empty object the first time', async () => {
  const seen = [];
  const collector = (id) => ({ id, collect: async (ctx) => (seen.push(ctx.state), [{ input: id, entries: items(20) }]) });
  const { upstreams } = await collect([collector('feed:b'), collector('feed:a')], { config }, { saved: { 'feed:b': before }, date: '2026-12-28' });
  assert.deepEqual(seen, [{ http: { etag: '"old"' }, lastGoodRead: before.lastGoodRead }, { http: {} }]);
  assert.deepEqual(Object.keys(upstreams), ['feed:a', 'feed:b'], 'sorted by key');
  assert.deepEqual(upstreams['feed:b'].http, {}, 'a 200 without http forgets the old one');
});

test('a feed that throws or returns an error is left out of the run and keeps its record', async () => {
  const broken = [
    { id: 'feed:x', collect: async () => { throw new Error('boom'); } },
    fake('feed:x', { error: new Error('boom') }),
    fake('feed:x', { error: 'boom' }),
  ];
  for (const collector of broken) {
    const out = await collect([fake('aggregate', { entries: items(1) }), collector], { config }, { saved: { 'feed:x': before }, date: '2026-12-28' });
    assert.deepEqual(out.failed, [{ input: 'feed:x', error: 'boom', lastGoodRead: '2026-12-01' }]);
    assert.deepEqual(out.upstreams['feed:x'], before);
    assert.equal(out.upstreams.aggregate.count, 1);
    assert.equal(out.entries.length, 1);
  }
  const never = await run(fake('feed:y', { error: 'boom' }));
  assert.deepEqual(never.failed, [{ input: 'feed:y', error: 'boom', lastGoodRead: null }]);
  assert.deepEqual(never.upstreams, {});
});

test('a feed\'s error names no address', async () => {
  const error = 'GET https://user:pw@private.example/x?k=1 failed: getaddrinfo ENOTFOUND private.example (10.0.0.1:443)';
  const { failed } = await run(fake('feed:secret', { error }));
  assert.doesNotMatch(failed[0].error, /private|10\.0|https|pw/);
  assert.match(failed[0].error, /getaddrinfo ENOTFOUND/);
});

test('notModified is a good read that keeps the count, and the http unless a new one comes', async () => {
  const out = await run(fake('feed:x', { entries: items(2), notModified: true }), { 'feed:x': before });
  assert.deepEqual(out.failed, []);
  assert.deepEqual(out.upstreams['feed:x'], { lastGoodRead: '2026-12-28', count: 20, http: { etag: '"old"' } });
  assert.equal(out.entries.length, 2);
});

test('the Aggregate Repo\'s failure stops the run', async () => {
  await assert.rejects(run({ id: 'aggregate', collect: async () => { throw new AggregateError('down'); } }), AggregateError);
  await assert.rejects(run(fake('aggregate', { error: new AggregateError('down') })), AggregateError);
});

test('upstreams.json is written sorted by input and read back', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'upstreams-')), 'upstreams.json');
  assert.deepEqual(readUpstreams(path), {});
  writeUpstreams(path, { 'feed:b': before, aggregate: before });
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(path, 'utf8'))), ['aggregate', 'feed:b']);
  assert.deepEqual(readUpstreams(path), { aggregate: before, 'feed:b': before });
  writeFileSync(path, '{ "feed:b": https://secret');
  assert.throws(() => readUpstreams(path), (error) => !error.message.includes('secret'));
});

test('two copies of upstreams.json merge to the newer good read per input', () => {
  const row = STATE_FILES.find((file) => file.path === 'upstreams.json');
  assert.deepEqual(row, { path: 'upstreams.json', rule: 'upstreams', seed: { download: false, upload: false } });
  const dir = mkdtempSync(join(tmpdir(), 'upstreams-'));
  const at = (day, count) => ({ lastGoodRead: `2026-12-${day}`, count, http: {} });
  writeUpstreams(join(dir, 'ours'), { aggregate: at('20', 1), 'feed:both': at('20', 2), 'feed:tie': at('20', 3), 'feed:ours': at('01', 4) });
  writeUpstreams(join(dir, 'theirs'), { aggregate: at('25', 5), 'feed:both': at('19', 6), 'feed:tie': at('20', 7), 'feed:theirs': at('01', 8) });
  const out = join(dir, 'out');
  MERGE_RULES.upstreams({ ours: join(dir, 'ours'), theirs: join(dir, 'theirs'), out });
  assert.deepEqual(Object.entries(readUpstreams(out)).map(([input, record]) => [input, record.count]), [
    ['aggregate', 5], ['feed:both', 2], ['feed:ours', 4], ['feed:theirs', 8], ['feed:tie', 3],
  ]);
  MERGE_RULES.upstreams({ ours: join(dir, 'none'), theirs: join(dir, 'none'), out });
  assert.equal(existsSync(out), false);
});

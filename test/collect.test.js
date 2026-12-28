import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { collect } from '../src/collect.js';
import { aggregateCollector, AggregateError } from '../src/aggregate.js';

const fixtureText = await readFile(new URL('./fixtures/repo.json', import.meta.url), 'utf8');
const config = { aggregateURL: 'https://fastsign.dev/repo.json', minEntryRatio: 0.5, ipaReads: { userAgent: 'test' } };
const context = (body, status = 200) => ({ config, fetch: async () => new Response(body, { status }) });

test('collect runs each Collector and passes their Entries through in order', async () => {
  const ctx = { config };
  const fake = (input, entries) => ({ id: input, collect: async (given) => (assert.equal(given.config, config), [{ input, entries }]) });
  const collected = await collect([fake('aggregate', [{ name: 'b' }, { name: 'a' }]), fake('feed:x', [{ name: 'c' }])], ctx);
  assert.deepEqual(collected.results.map((r) => r.input), ['aggregate', 'feed:x']);
  assert.deepEqual(collected.entries.map((e) => e.name), ['b', 'a', 'c']);
});

test('the Aggregate Repo Collector returns its Entries as they came, and the raw text', async () => {
  const [result, ...rest] = await aggregateCollector().collect(context(fixtureText));
  assert.deepEqual(rest, []);
  assert.equal(result.input, 'aggregate');
  assert.deepEqual(result.entries, JSON.parse(fixtureText).apps);
  assert.equal(result.text, fixtureText);
});

test('the Aggregate Repo Collector reads a saved file instead of downloading', async () => {
  const aggregateFile = new URL('./fixtures/repo.json', import.meta.url);
  const fetch = async () => assert.fail('nothing to download');
  const [result] = await aggregateCollector().collect({ config, fetch, aggregateFile });
  assert.equal(result.text, fixtureText);
});

test('the Aggregate Repo Collector keeps the sanity check and its stop', async () => {
  await assert.rejects(aggregateCollector().collect(context('nope', 503)), AggregateError);
  await assert.rejects(aggregateCollector().collect(context('{"apps":[]}')), /has no Entries/);
  await assert.rejects(aggregateCollector({ previousEntryCount: 1000 }).collect(context(fixtureText)), /fewer than half/);
});

const input = (name, ...entries) => ({ id: name, collect: async () => [{ input: name, entries }] });
const item = (name, url) => ({ name, downloadURL: url, versions: [{ version: '1', downloadURL: url }] });
const token = (value) => `https://fastsign.dev/d/${value}/chan/a.ipa`;

test('Entries with one Facts key are one: a feed wins over the Aggregate Repo, the slug that sorts first over another', async () => {
  const shared = 'https://example.com/shared.ipa';
  const { entries, listings } = await collect([
    input('feed:zeta', item('zeta copy', shared), item('zeta only', 'https://example.com/z.ipa')),
    input('aggregate', item('first', 'https://example.com/first.ipa'), item('aggregate copy', shared)),
    input('feed:alpha', item('alpha copy', shared)),
  ], { config });
  // Aggregate first, then the feeds in slug order, each in its own order.
  assert.deepEqual(entries.map((e) => e.name), ['first', 'alpha copy', 'zeta only']);
  assert.deepEqual(listings.get(shared), { from: { aggregate: 1, 'feed:alpha': 0, 'feed:zeta': 0 }, sourceSlug: 'alpha' });
  assert.equal(listings.get('https://example.com/first.ipa').sourceSlug, undefined);
});

test('a merged Entry keeps the newest real URL, the one the Aggregate Repo gives', async () => {
  const feed = item('feed copy', token('old'));
  const { entries } = await collect([input('aggregate', item('aggregate copy', token('new'))), input('feed:x', feed)], { config });
  assert.deepEqual(entries, [item('feed copy', token('new'))]);
  assert.equal(feed.downloadURL, token('old'), 'the input is not changed');
});

test('one input\'s own Entries are never merged, and those without a URL all stay', async () => {
  const url = 'https://example.com/a.ipa';
  const { entries } = await collect([input('aggregate', item('a', url), item('b', url), { name: 'no url' }, { name: 'no url 2' })], { config });
  assert.deepEqual(entries.map((e) => e.name), ['a', 'b', 'no url', 'no url 2']);
});

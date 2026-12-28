import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { collect } from '../src/collect.js';
import { aggregateCollector, AggregateError } from '../src/aggregate.js';

const fixtureText = await readFile(new URL('./fixtures/repo.json', import.meta.url), 'utf8');
const config = { aggregateURL: 'https://fastsign.dev/repo.json', minEntryRatio: 0.5, ipaReads: { userAgent: 'test' } };
const context = (body, status = 200) => ({ config, fetch: async () => new Response(body, { status }) });

test('collect runs each Collector and passes their Entries through in order', async () => {
  const ctx = {};
  const fake = (input, entries) => ({ id: input, collect: async (given) => (assert.equal(given, ctx), [{ input, entries }]) });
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

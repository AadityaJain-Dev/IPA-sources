import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fetchAggregate, checkSanity, cleanAggregate, AggregateError } from '../src/aggregate.js';

const fixtureText = await readFile(new URL('./fixtures/repo.json', import.meta.url), 'utf8');
const fixture = () => JSON.parse(fixtureText);
const PROMO = '\\s*Get pinged when any of your tweaks update\\. Free on Discord:\\s*https://discord\\.gg/mnJjP5qJRC\\s*$';

function fakeFetch(body, { status = 200 } = {}) {
  return async () => new Response(body, { status });
}

test('fetchAggregate returns the parsed repo and its raw text', async () => {
  const result = await fetchAggregate('https://fastsign.dev/repo.json', { fetch: fakeFetch(fixtureText) });
  assert.equal(result.data.apps.length, fixture().apps.length);
  assert.equal(result.text, fixtureText);
});

test('fetchAggregate fails on HTTP errors, network errors and bad JSON', async () => {
  await assert.rejects(fetchAggregate('https://x', { fetch: fakeFetch('nope', { status: 503 }) }), AggregateError);
  await assert.rejects(
    fetchAggregate('https://x', { fetch: async () => { throw new TypeError('fetch failed'); } }),
    /Could not download/,
  );
  await assert.rejects(fetchAggregate('https://x', { fetch: fakeFetch('{not json') }), /not valid JSON/);
});

test('checkSanity accepts a normal repo on the first run (no previous count)', () => {
  assert.deepEqual(checkSanity(fixture(), { previousEntryCount: null, minEntryRatio: 0.5 }), { entryCount: 14 });
});

test('checkSanity rejects a repo without an apps list or with non-object entries', () => {
  assert.throws(() => checkSanity({ name: 'x' }, { minEntryRatio: 0.5 }), /no "apps" list/);
  assert.throws(() => checkSanity({ apps: [{}, 'x'] }, { minEntryRatio: 0.5 }), /Entry 1 is not an object/);
  assert.throws(() => checkSanity({ apps: [] }, { minEntryRatio: 0.5 }), /has no Entries/);
});

test('checkSanity rejects a repo that shrank below the ratio and accepts one just above it', () => {
  const repo = fixture(); // 14 Entries
  assert.throws(() => checkSanity(repo, { previousEntryCount: 29, minEntryRatio: 0.5 }), /14 Entries, fewer than half of the previous 29/);
  assert.doesNotThrow(() => checkSanity(repo, { previousEntryCount: 28, minEntryRatio: 0.5 }));
});

test('cleanAggregate drops news, strips the aggregator promo everywhere and keeps the Source text', () => {
  const original = fixture();
  const cleaned = cleanAggregate(original, { stripDescriptionPatterns: [PROMO] });
  assert.deepEqual(cleaned.news, []);
  for (const entry of cleaned.apps) {
    assert.doesNotMatch(entry.localizedDescription, /discord\.gg\/mnJjP5qJRC/);
    assert.doesNotMatch(entry.versions[0].localizedDescription, /discord\.gg\/mnJjP5qJRC/);
  }
  assert.equal(cleaned.apps[1].localizedDescription, 'A test app.');
  // The input is not mutated.
  assert.equal(original.news.length, 1);
  assert.match(original.apps[1].localizedDescription, /discord/);
});

test('cleanAggregate leaves descriptions without the promo untouched', () => {
  const repo = { apps: [{ localizedDescription: 'Join discord.gg/other for help', versions: [{}] }], news: [] };
  const cleaned = cleanAggregate(repo, { stripDescriptionPatterns: [PROMO] });
  assert.equal(cleaned.apps[0].localizedDescription, 'Join discord.gg/other for help');
});

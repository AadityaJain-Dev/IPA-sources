import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_STATE, matches, sortSources, nextSort, unverifiedTone, toHash, fromHash } from '../src/page/logic.js';

const source = (slug, more = {}) => ({ slug, name: slug, kind: 'telegram', trust: 'standard', apps: 1, entries: 1, unverified: 0, url: `https://ipa.example/sources/${slug}.json`, ...more });
const all = [
  source('unclassified', { name: 'Unclassified', kind: 'mixed', apps: 999, trust: 'trusted' }),
  source('small-trusted', { name: 'beta', trust: 'trusted', apps: 2, entries: 9 }),
  source('big-standard', { name: 'Alpha', kind: 'developer', apps: 50, entries: 60, unverified: 7 }),
  source('caution', { name: 'gamma', kind: 'website', trust: 'caution', apps: 80, entries: 81, unverified: 1 }),
  source('big-trusted', { name: 'Delta', kind: 'repository', trust: 'trusted', apps: 40, entries: 40 }),
];
const slugs = (list) => list.map((s) => s.slug);
const shown = (state) => slugs(all.filter((s) => matches(s, { ...DEFAULT_STATE, ...state })));

test('by default: by Trust Level, best first, then by app count, Unclassified last', () => {
  assert.deepEqual(slugs(sortSources(all, DEFAULT_STATE)), ['big-trusted', 'small-trusted', 'big-standard', 'caution', 'unclassified']);
});

test('Verified ranks above Trusted and Unverified below Standard; "trusted only" keeps Verified too', () => {
  const levels = [
    source('u', { trust: 'unverified', apps: 90 }),
    source('c', { trust: 'caution', apps: 99 }),
    source('s', { apps: 5 }),
    source('t', { trust: 'trusted', apps: 1 }),
    source('v', { trust: 'verified', apps: 1 }),
    source('odd', { trust: 'nonsense', apps: 4 }),
  ];
  assert.deepEqual(slugs(sortSources(levels, DEFAULT_STATE)), ['v', 't', 's', 'odd', 'u', 'c']);
  assert.deepEqual(slugs(sortSources(levels, { sort: 'trust', dir: 'desc' })), ['c', 'u', 's', 'odd', 't', 'v']);
  assert.deepEqual(slugs(levels.filter((s) => matches(s, { ...DEFAULT_STATE, trusted: true }))), ['t', 'v']);
});

test('sorting by a column keeps Unclassified last in both directions', () => {
  assert.deepEqual(slugs(sortSources(all, { sort: 'name', dir: 'asc' })), ['big-standard', 'small-trusted', 'big-trusted', 'caution', 'unclassified']);
  assert.deepEqual(slugs(sortSources(all, { sort: 'apps', dir: 'asc' })), ['small-trusted', 'big-trusted', 'big-standard', 'caution', 'unclassified']);
  assert.deepEqual(slugs(sortSources(all, { sort: 'trust', dir: 'asc' })), ['big-trusted', 'small-trusted', 'big-standard', 'caution', 'unclassified']);
});

test('a header click sorts, reverses, then returns to the default order', () => {
  const first = nextSort({ sort: null, dir: null }, 'apps');
  assert.deepEqual(first, { sort: 'apps', dir: 'desc' });
  const second = nextSort(first, 'apps');
  assert.deepEqual(second, { sort: 'apps', dir: 'asc' });
  assert.deepEqual(nextSort(second, 'apps'), { sort: null, dir: null });
  assert.deepEqual(nextSort(first, 'name'), { sort: 'name', dir: 'asc' });
});

test('filters: type, trusted only, no unverified, minimums and search over name and URL', () => {
  assert.equal(shown({}).length, all.length);
  assert.deepEqual(shown({ types: ['developer', 'website'] }), ['big-standard', 'caution']);
  assert.deepEqual(shown({ trusted: true }), ['unclassified', 'small-trusted', 'big-trusted']);
  assert.deepEqual(shown({ verified: true }), ['unclassified', 'small-trusted', 'big-trusted']);
  assert.deepEqual(shown({ apps: 50 }), ['unclassified', 'big-standard', 'caution']);
  assert.deepEqual(shown({ versions: 61 }), ['caution']);
  assert.deepEqual(shown({ q: ' ALPHA ' }), ['big-standard']);
  assert.deepEqual(shown({ q: 'sources/caut' }), ['caution']);
  // The part of the URL every Source shares only counts when a URL is being typed, or it would match them all.
  assert.deepEqual(shown({ q: 'ipa' }), []);
  assert.deepEqual(shown({ q: 'https://ipa.example/sources/caution.json' }), ['caution']);
});

test('the Unverified pill is green at 0, red at the highest count, amber between', () => {
  assert.equal(unverifiedTone(0, 7), 'green');
  assert.equal(unverifiedTone(7, 7), 'red');
  assert.equal(unverifiedTone(1, 7), 'amber');
  assert.equal(unverifiedTone(0, 0), 'green');
});

test('the filter state survives the URL hash; the default state leaves it empty', () => {
  assert.equal(toHash(DEFAULT_STATE), '');
  const state = { ...DEFAULT_STATE, q: 'a&b #c', types: ['telegram', 'mixed'], trusted: true, verified: true, apps: 5, versions: 10, sort: 'entries', dir: 'asc' };
  assert.deepEqual(fromHash(toHash(state)), state);
  assert.deepEqual(fromHash(''), DEFAULT_STATE);
  assert.deepEqual(fromHash('#type=telegram,nonsense&apps=-3&versions=abc&sort=evil&dir=up'), { ...DEFAULT_STATE, types: ['telegram'] });
});

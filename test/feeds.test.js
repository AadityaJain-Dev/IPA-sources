import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkSlug, duplicateIdentifiers, FeedsError, loadFeeds, suggestSlug } from '../src/feeds.js';
import { developerSlug, loadSources, UNCLASSIFIED } from '../src/sources.js';
import { loadConfig } from '../src/config.js';

const AGGREGATE = 'https://aggregate.example/repo.json';
const sources = loadSources({
  sources: [{ slug: 'tubevault', name: 'TubeVault', kind: 'repository', match: [{ host: 'repo.ballermc.com' }] }],
});

async function load(text) {
  const path = join(await mkdtemp(join(tmpdir(), 'feeds-')), 'feeds.json');
  await writeFile(path, text);
  return loadFeeds(path, { sources, aggregateURL: AGGREGATE });
}

/** The error loadFeeds refuses the text with. */
async function refusal(text) {
  let error;
  await assert.rejects(load(text), (thrown) => {
    error = thrown;
    return thrown instanceof FeedsError;
  });
  return error.message;
}

test('loadFeeds returns public and private feeds in slug order and marks the slugs sources.json has', async () => {
  const feeds = await load(`{
  "a-feed": "https://a.example/apps.json",
  "secret-bridge": "private",
  "tubevault": "https://repo.ballermc.com/apps.json"
}
`);
  assert.deepEqual(feeds, [
    { slug: 'a-feed', url: 'https://a.example/apps.json', known: false },
    { slug: 'secret-bridge', private: true, known: false },
    { slug: 'tubevault', url: 'https://repo.ballermc.com/apps.json', known: true },
  ]);
});

test('loadFeeds takes an empty file, a byte order mark, CRLF lines and several private feeds', async () => {
  assert.deepEqual(await load('{}\n'), []);
  const feeds = await load('\uFEFF{\r\n  "one-feed": "private",\r\n  "two-feed": "private"\r\n}\r\n');
  assert.deepEqual(feeds.map((f) => f.slug), ['one-feed', 'two-feed']);
});

for (const [label, text] of [
  ['a list', '[]'],
  ['null', 'null'],
  ['a string', '"https://a.example/"'],
  ['a number', '3'],
]) {
  test(`loadFeeds refuses ${label}`, async () => {
    assert.match(await refusal(text), /feeds\.json must be an object/);
  });
}

test('loadFeeds refuses broken JSON and says where', async () => {
  const message = await refusal('{\n  "a-feed": "https://a.example/",\n}\n');
  assert.match(message, /feeds\.json is not valid JSON/);
  assert.match(message, /line 3/);
});

test('loadFeeds names a line even when JSON.parse gives none', async () => {
  assert.match(await refusal("{\n  \"a-feed\": \"https://a.example/\",\n  \"b-feed\": 'https://b.example/'\n}\n"), /line 3/);
});

test('loadFeeds refuses a missing file', async () => {
  const path = join(await mkdtemp(join(tmpdir(), 'feeds-')), 'feeds.json');
  await assert.rejects(loadFeeds(path, { sources, aggregateURL: AGGREGATE }), (error) => error instanceof FeedsError && /Could not read/.test(error.message));
});

test('loadFeeds needs the Aggregate Repo URL, so that check can never be skipped', async () => {
  await assert.rejects(loadFeeds('feeds.json', { sources }), TypeError);
});

/** A file with these lines between the braces; the first one is line 2. */
const file = (...lines) => `{\n  ${lines.join(',\n  ')}\n}\n`;
const URL_A = 'https://a.example/apps.json';
const URL_B = 'https://b.example/apps.json';

for (const [label, text, slug, line, reason] of [
  ['a duplicate key', file(`"a-feed": "${URL_A}"`, `"a-feed": "${URL_B}"`), 'a-feed', 3, /twice.*line 2/],
  ['a duplicate key spelled with an escape', file(`"a-feed": "${URL_A}"`, `"a\\u002dfeed": "${URL_B}"`), 'a-feed', 3, /twice/],
  ['unsorted keys', file(`"b-feed": "${URL_B}"`, `"a-feed": "${URL_A}"`), 'a-feed', 3, /before "b-feed"/],
  ['an http URL', file('"a-feed": "http://a.example/apps.json"'), 'a-feed', 2, /https/],
  ['a value that is not a URL', file('"a-feed": "Private"'), 'a-feed', 2, /https/],
  ['a value that is not a string', file('"a-feed": { "url": "https://a.example/" }'), 'a-feed', 2, /https/],
  ['a duplicate URL', file(`"a-feed": "${URL_A}"`, '"b-feed": "https://A.example:443/apps.json"'), 'b-feed', 3, /same URL as "a-feed"/],
  ['a URL that differs only in its fragment', file(`"a-feed": "${URL_A}"`, `"b-feed": "${URL_A}#2"`), 'b-feed', 3, /same URL as "a-feed"/],
  ['the Aggregate Repo URL', file(`"a-feed": "${AGGREGATE}"`), 'a-feed', 2, /Aggregate Repo/],
  ['the Aggregate Repo URL written another way', file('"a-feed": "HTTPS://Aggregate.example:443/repo.json#x"'), 'a-feed', 2, /Aggregate Repo/],
  ['repo-ipa', file(`"repo-ipa": "${URL_A}"`), 'repo-ipa', 2, /generic/],
  ['a slug of two characters', file(`"ab": "${URL_A}"`), 'ab', 2, /3 to 40/],
  ['a slug of 41 characters', file(`"${'a'.repeat(41)}": "${URL_A}"`), 'a'.repeat(41), 2, /3 to 40/],
  ['unclassified', file(`"unclassified": "${URL_A}"`), 'unclassified', 2, /reserved/],
  ['github-foo', file(`"github-foo": "${URL_A}"`), 'github-foo', 2, /reserved for Developer Sources/],
  ['Bad_Slug', file(`"Bad_Slug": "${URL_A}"`), 'Bad_Slug', 2, /lowercase letters, digits and single dashes/],
  ['a bad slug after a good one', file(`"a-feed": "${URL_A}"`, `"z_feed": "${URL_B}"`), 'z_feed', 3, /lowercase/],
]) {
  test(`loadFeeds refuses ${label}, naming the slug and its line`, async () => {
    const message = await refusal(text);
    assert.match(message, new RegExp(`feeds\\.json line ${line}\\b`));
    assert.ok(message.includes(`"${slug}"`), message);
    assert.match(message, reason);
  });
}

test('loadFeeds never puts a feed URL in an error', async () => {
  for (const text of [
    file('"a-feed": "http://secret.example/token"'),
    file('"a-feed": "https://secret.example/token"', '"b-feed": "https://secret.example/token"'),
    file('"ab": "https://secret.example/token"'),
  ]) {
    assert.doesNotMatch(await refusal(text), /secret\.example|token/);
  }
});

test('checkSlug accepts meaningful slugs of 3 to 40 characters', () => {
  for (const slug of ['abc', 'a1-b2', 'ipa-dark', 'apptesters-ipa-repo', 'github', 'githubber', 'sources', 'a'.repeat(40)]) {
    assert.doesNotThrow(() => checkSlug(slug), slug);
  }
});

test('checkSlug refuses every other shape', () => {
  for (const slug of ['', 'a b', 'a--b', '-abc', 'abc-', 'abc\n', 'café', 'a.b', 42, null, undefined]) {
    assert.throws(() => checkSlug(slug), FeedsError, JSON.stringify(slug));
  }
});

test('checkSlug refuses slugs of generic words only', () => {
  for (const slug of ['repo', 'ipa', 'ipas', 'source', 'store', 'library', 'ipa-store-library', 'ipas-repo']) {
    assert.throws(() => checkSlug(slug), /generic/, slug);
  }
});

test('every slug in sources.json passes checkSlug, so a feed can be listed under it', async () => {
  const real = JSON.parse(await readFile(new URL('../sources.json', import.meta.url), 'utf8'));
  for (const { slug } of real.sources) assert.doesNotThrow(() => checkSlug(slug), slug);
});

test('no feed can take a slug the build makes itself', () => {
  assert.throws(() => checkSlug(UNCLASSIFIED.slug), /reserved/);
  for (const owner of ['a', 'Neoncat-OG', 'khanhduytran0', 'x_y']) assert.throws(() => checkSlug(developerSlug(owner)), /reserved/);
  assert.equal(suggestSlug('Unclassified'), null);
  assert.equal(suggestSlug('GitHub Releases'), null);
});

for (const [name, slug] of [
  ["Blatant's IPA Library", 'blatants-ipa-library'],
  ['Blatant’s IPA Library', 'blatants-ipa-library'],
  ['Lãng Khách 🇻🇳', 'lang-khach'],
  ['  @ipa_dark — IPAs!  ', 'ipa-dark-ipas'],
  ['OwO Source', 'owo-source'],
  // 60 characters; the 40th falls inside "Collection", so the cut is at the dash before it.
  ['Alpha Bravo Charlie Delta Echo Foxtrot Collection Golf Hotel', 'alpha-bravo-charlie-delta-echo-foxtrot'],
  // A word that ends exactly at 40 characters is kept.
  ['Alpha Bravo Charlie Delta Echo Foxtrot X Golf', 'alpha-bravo-charlie-delta-echo-foxtrot-x'],
  ['x'.repeat(60), 'x'.repeat(40)],
]) {
  test(`suggestSlug turns ${JSON.stringify(name)} into ${slug}`, () => {
    assert.equal(suggestSlug(name), slug);
  });
}

test('suggestSlug gives null when no usable slug is left', () => {
  // "IPA <a 40-letter word>" is cut back to "ipa", which is only a generic word.
  for (const name of ['IPA Library', 'Repo', '', '!!!', '🇻🇳', 'ab', `IPA ${'x'.repeat(40)}`, undefined, null, 7, {}]) {
    assert.equal(suggestSlug(name), null, JSON.stringify(name));
  }
});

test('duplicateIdentifiers flags the later feed in slug order', () => {
  const result = (slug, identifier) => ({ input: `feed:${slug}`, entries: [], meta: { identifier } });
  const later = result('b-feed', 'com.example.repo');
  const last = result('c-feed', 'com.example.repo');
  // Given out of order, to show the slug decides and not the position.
  const results = [last, later, result('a-feed', 'com.example.repo'), result('d-feed', 'com.example.other')];
  assert.deepEqual(duplicateIdentifiers(results), [later, last]);
});

test('duplicateIdentifiers ignores failed feeds, missing identifiers and the Aggregate Repo', () => {
  const results = [
    { input: 'aggregate', entries: [], meta: { identifier: 'com.example.repo' } },
    { input: 'feed:a-feed', error: 'HTTP 500' },
    { input: 'feed:b-feed', entries: [], meta: {} },
    { input: 'feed:c-feed', entries: [], meta: { identifier: '' } },
    { input: 'feed:d-feed', entries: [], meta: { identifier: '' } },
    { input: 'feed:e-feed', entries: [], meta: { identifier: 'com.example.repo' } },
    { input: 'feed:f-feed', notModified: true },
  ];
  assert.deepEqual(duplicateIdentifiers(results), []);
});

test('the real feeds.json passes', async () => {
  const real = loadSources(JSON.parse(await readFile(new URL('../sources.json', import.meta.url), 'utf8')));
  const { aggregateURL } = await loadConfig();
  const feeds = await loadFeeds(new URL('../feeds.json', import.meta.url), { sources: real, aggregateURL });
  assert.ok(Array.isArray(feeds));
});

test('loadFeeds refuses a URL with a login in it, without echoing it', async () => {
  for (const url of ['https://user:secretword@a.example/apps.json', 'https://secretword@a.example/apps.json']) {
    const message = await refusal(`{\n  "a-feed": "${url}"\n}`);
    assert.match(message, /line 2.*"a-feed".*without a login/);
    assert.doesNotMatch(message, /secretword/);
  }
});

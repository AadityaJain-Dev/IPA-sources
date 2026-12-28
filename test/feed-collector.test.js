// The Feed Collector on its own, against the fake host (docs/design.md "Pipeline", "Collect").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateConfig } from '../src/config.js';
import { collect } from '../src/collect.js';
import { feedCollectors } from '../src/feed-collector.js';
import { FEED_LIMITS } from '../src/feed-parser.js';
import { fakeFetch, fakeClock } from './helpers/fake-host.js';

const config = validateConfig({
  aggregateURL: 'https://fastsign.dev/repo.json',
  baseURL: 'https://example.github.io/ipa-sources',
  identifierPrefix: 'io.github.example.ipa-sources',
  ipaReads: { maxPerRun: 100, concurrency: { default: 2 }, delayMs: 0, timeoutMs: 5000, maxTries: 3 },
});

const app = (name) => ({ name, bundleIdentifier: `com.example.${name}`, version: '1.0', versionDate: '2026-12-01', downloadURL: `https://files.example/${name}.ipa`, size: 1 });
const feedText = (names, extra = {}) => Buffer.from(JSON.stringify({ name: 'A Feed', ...extra, apps: names.map(app) }));
const url = (slug) => `https://${slug}.example/apps.json`;
const feed = (slug, address = url(slug)) => ({ slug, url: address });

function run(feeds, files, { saved = {}, date = '2026-12-02', lines = new Map(), clock = fakeClock() } = {}) {
  const fetch = fakeFetch(files);
  const sent = [];
  const logged = [];
  const spy = (address, init) => {
    sent.push({ address, headers: init?.headers ?? {} });
    return fetch(address, init);
  };
  const ctx = { config, fetch: spy, hostState: new Map(), clock, log: (m) => logged.push(m), archive: { lines } };
  return collect(feedCollectors(feeds), ctx, { saved, date }).then((collected) => ({ ...collected, sent, logged, clock }));
}

const errorOf = (collected, slug) => collected.failed.find((f) => f.input === `feed:${slug}`)?.error;

test('a 200 gives the feed\'s Entries, its validators, identifier and skipped versions; private feeds are left out', async () => {
  const body = Buffer.from(JSON.stringify({ identifier: 'com.a', apps: [app('one'), { name: 'x', downloadURL: 'http://files.example/x.ipa' }] }));
  const got = await run([feed('alpha'), { slug: 'secret', private: true }], {
    [url('alpha')]: () => new Response(body, { headers: { etag: '"v1"', 'last-modified': 'Tue, 01 Dec 2026 00:00:00 GMT' } }),
  });
  assert.deepEqual(got.entries.map((e) => e.name), ['one']);
  assert.deepEqual(got.results.map((r) => r.input), ['feed:alpha']);
  assert.deepEqual(got.results[0].skipped, [{ reason: 'no HTTPS downloadURL', count: 1 }]);
  assert.deepEqual(got.upstreams['feed:alpha'], { lastGoodRead: '2026-12-02', count: 1, http: { etag: '"v1"', lastModified: 'Tue, 01 Dec 2026 00:00:00 GMT' }, identifier: 'com.a' });
  assert.equal(got.sent[0].headers['user-agent'], 'ipa-sources-bot');
  assert.deepEqual(got.failed, []);
});

test('a 304 re-lists the archived Entries of the last good read, at their positions, and moves lastGoodRead', async () => {
  const line = (name, position, lastSeen, from = 'feed:alpha') => [name, { entry: app(name), lastSeen, from: { [from]: position } }];
  const lines = new Map([
    line('second', 1, '2026-12-01'),
    line('first', 0, '2026-12-01'),
    line('dropped', 2, '2026-11-20'),
    line('other', 0, '2026-12-01', 'feed:beta'),
  ]);
  const saved = { 'feed:alpha': { lastGoodRead: '2026-12-01', count: 2, http: { etag: '"v1"', lastModified: 'then' }, identifier: 'com.a' } };
  const got = await run([feed('alpha')], { [url('alpha')]: () => new Response(null, { status: 304 }) }, { saved, lines });
  assert.equal(got.sent[0].headers['if-none-match'], '"v1"');
  assert.equal(got.sent[0].headers['if-modified-since'], 'then');
  assert.deepEqual(got.entries.map((e) => e.name), ['first', 'second']);
  assert.deepEqual(got.upstreams['feed:alpha'], { ...saved['feed:alpha'], lastGoodRead: '2026-12-02' });
});

test('with nothing archived for a feed, its request is not conditional', async () => {
  const saved = { 'feed:alpha': { lastGoodRead: '2026-12-01', count: 1, http: { etag: '"v1"' } } };
  const got = await run([feed('alpha')], { [url('alpha')]: feedText(['one']) }, { saved });
  assert.equal(got.sent[0].headers['if-none-match'], undefined);
  assert.equal(got.entries.length, 1);
});

test('oversize, not HTTPS, unparseable, empty, broken and repeated feeds each fail alone', async () => {
  const got = await run(
    [
      feed('big'),
      feed('broken'),
      feed('empty'),
      feed('first'),
      feed('insecure', 'http://insecure.example/apps.json'),
      feed('login', 'https://user:pass@login.example/apps.json'),
      feed('moved'),
      feed('second'),
      feed('to-http'),
      feed('to-login'),
      feed('web-page'),
    ],
    {
      [url('big')]: Buffer.alloc(FEED_LIMITS.text + 1, 0x20),
      [url('broken')]: () => new Response('no', { status: 500 }),
      [url('empty')]: feedText([]),
      [url('first')]: feedText(['one'], { identifier: 'com.same' }),
      [url('second')]: feedText(['two'], { identifier: 'com.same' }),
      [url('to-http')]: () => new Response(null, { status: 302, headers: { location: 'http://plain.example/a.json' } }),
      [url('to-login')]: () => new Response(null, { status: 302, headers: { location: 'https://u:p@else.example/a.json' } }),
      [url('web-page')]: Buffer.from('<!DOCTYPE html>'),
    },
  );
  assert.deepEqual(got.entries.map((e) => e.name), ['one']);
  const expected = {
    big: /over the 40 MB limit/,
    broken: /HTTP 500/,
    empty: /no version/,
    insecure: /not an HTTPS URL/,
    login: /not an HTTPS URL/,
    moved: /HTTP 404/,
    second: /identifier repeats that of an earlier feed/,
    'to-http': /redirect/,
    'to-login': /redirect/,
    'web-page': /not valid JSON/,
  };
  assert.deepEqual(got.failed.map((f) => f.input), Object.keys(expected).map((slug) => `feed:${slug}`));
  for (const [slug, why] of Object.entries(expected)) assert.match(errorOf(got, slug), why, slug);
  assert.equal(got.sent.filter((r) => r.address === url('broken')).length, 1, 'a 500 is not retried');
});

test('the identifier of a feed that answers 304, or fails today, still counts', async () => {
  const record = (identifier) => ({ lastGoodRead: '2026-12-01', count: 1, http: { etag: '"1"' }, identifier });
  const lines = new Map([['k', { entry: app('one'), lastSeen: '2026-12-01', from: { 'feed:alpha': 0 } }]]);
  const got = await run(
    [feed('alpha'), feed('beta'), feed('gamma'), feed('later')],
    {
      [url('alpha')]: () => new Response(null, { status: 304 }),
      [url('beta')]: feedText(['two'], { identifier: 'com.a' }),
      [url('later')]: feedText(['three'], { identifier: 'com.down' }),
    },
    { saved: { 'feed:alpha': record('com.a'), 'feed:gamma': record('com.down') }, lines },
  );
  assert.match(errorOf(got, 'beta'), /identifier repeats/);
  assert.match(errorOf(got, 'later'), /identifier repeats/);
});

for (const status of [403, 429, 503]) {
  test(`a feed that keeps answering ${status} is given up after about 5 minutes`, async () => {
    const clock = fakeClock();
    const start = clock.now();
    const got = await run([feed('alpha'), feed('beta', 'https://alpha.example/other.json')], { [url('alpha')]: () => new Response('', { status }) }, { clock });
    assert.match(errorOf(got, 'alpha'), new RegExp(`HTTP ${status}`));
    assert.match(errorOf(got, 'beta'), /skipped for the rest of this run/);
    const minutes = (clock.now() - start) / 60_000;
    assert.ok(minutes >= 4 && minutes <= 6, `${minutes} min`);
  });
}

test('one feed host that does not answer is not taken for the internet being down', async () => {
  const refused = () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } }); };
  const got = await run([feed('alpha'), feed('beta')], { [url('alpha')]: refused, [url('beta')]: feedText(['one']) });
  assert.match(errorOf(got, 'alpha'), /ECONNREFUSED/);
  assert.equal(got.entries.length, 1);
});

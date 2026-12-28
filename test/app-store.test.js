import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateConfig } from '../src/config.js';
import { dueBundleIDs, lookUpApps, KEPT_KEYS } from '../src/app-store.js';
import { fakeClock } from './helpers/fake-host.js';

const config = validateConfig({
  aggregateURL: 'https://a.example/repo.json',
  baseURL: 'https://a.example',
  identifierPrefix: 'io.github.example.ipa-sources',
});
const NOW = new Date('2026-12-28T03:00:00.000Z');
const daysAgo = (days) => new Date(NOW.getTime() - days * 86_400_000).toISOString();

let nextID = 100;
const app = (bundleId, extra = {}) => ({ trackId: nextID++, bundleId, trackName: `Name of ${bundleId}`, ...extra });

/**
 * A fake lookup API. `stores` maps a storefront to the apps it has; `answer` may replace any answer (return a
 * Response, or throw), and `undefined` falls through.
 */
function lookupAPI(stores = {}, answer = () => undefined) {
  const requests = [];
  const clock = fakeClock(NOW.getTime());
  const fetch = async (address) => {
    const url = new URL(address);
    assert.equal(url.origin + url.pathname, 'https://itunes.apple.com/lookup');
    const request = {
      country: url.searchParams.get('country'),
      ids: url.searchParams.get('id')?.split(',').map(Number),
      bundleIds: url.searchParams.get('bundleId')?.split(','),
      at: clock.now(),
    };
    requests.push(request);
    const replaced = await answer(request, requests.length);
    if (replaced) return replaced;
    const results = (stores[request.country] ?? []).filter((found) => (request.ids ? request.ids.includes(found.trackId) : request.bundleIds.some((id) => id.toLowerCase() === found.bundleId.toLowerCase())));
    return new Response(JSON.stringify({ resultCount: results.length, results }), { status: 200 });
  };
  return { fetch, requests, clock };
}

const run = (api, bundleIDs, records = new Map(), options = {}) =>
  lookUpApps({ records, bundleIDs, config, fetch: api.fetch, clock: api.clock, now: () => NOW, ...options });

const found = (key, extra = {}) => [key, { key, status: 'ok', checkedAt: daysAgo(31), firstFoundAt: daysAgo(90), storefront: 'us', trackId: 7, ...extra }];
const missing = (key, checkedAt = daysAgo(31)) => [key, { key, status: 'missing', checkedAt }];

test('a new bundle ID found in us is asked once and recorded', async () => {
  const api = lookupAPI({ us: [app('com.a.one', { trackId: 11 })] });
  const { records, stats } = await run(api, ['com.a.one']);
  assert.deepEqual(api.requests.map((r) => [r.country, r.bundleIds]), [['us', ['com.a.one']]]);
  assert.deepEqual(records.get('com.a.one'), { key: 'com.a.one', status: 'ok', checkedAt: NOW.toISOString(), firstFoundAt: NOW.toISOString(), storefront: 'us', trackId: 11, trackName: 'Name of com.a.one' });
  assert.deepEqual(stats, { requests: 1, found: 1, missing: 0, failed: 0, failures: [] });
});

test('one found only in jp is asked in us, cn and jp, and no further', async () => {
  const api = lookupAPI({ jp: [app('com.a.jp')] });
  const { records } = await run(api, ['com.a.jp']);
  assert.deepEqual(api.requests.map((r) => r.country), ['us', 'cn', 'jp']);
  assert.equal(records.get('com.a.jp').storefront, 'jp');
});

test('one found nowhere gets a missing record after all four storefronts', async () => {
  const api = lookupAPI();
  const { records, stats } = await run(api, ['com.a.none']);
  assert.deepEqual(api.requests.map((r) => r.country), ['us', 'cn', 'jp', 'kr']);
  assert.deepEqual(records.get('com.a.none'), { key: 'com.a.none', status: 'missing', checkedAt: NOW.toISOString() });
  assert.equal(stats.missing, 1);
});

test('the answer\'s bundle ID matches whatever its case', async () => {
  const api = lookupAPI({ us: [app('com.A.One')] });
  const { records } = await run(api, ['com.a.one']);
  assert.equal(records.get('com.a.one').status, 'ok');
});

test('a due record with a trackId is checked by id in its storefront', async () => {
  const api = lookupAPI({ cn: [app('com.a.cn', { trackId: 7 })] });
  const { records } = await run(api, ['com.a.cn'], new Map([found('com.a.cn', { storefront: 'cn' })]));
  assert.deepEqual(api.requests.map((r) => [r.country, r.ids, r.bundleIds]), [['cn', [7], undefined]]);
  const record = records.get('com.a.cn');
  assert.equal(record.checkedAt, NOW.toISOString());
  assert.equal(record.firstFoundAt, daysAgo(90), 'the first find is kept');
});

test('a record under 30 days old is not asked', async () => {
  const api = lookupAPI();
  const records = new Map([found('com.a.fresh', { checkedAt: daysAgo(29) }), missing('com.a.gone', daysAgo(1))]);
  const result = await run(api, ['com.a.fresh', 'com.a.gone'], records);
  assert.equal(api.requests.length, 0);
  assert.deepEqual(result.records, records);
});

test('re-checks are capped per run, oldest first; new bundle IDs are not capped', () => {
  const ids = Array.from({ length: 300 }, (_, i) => `com.old.${String(i).padStart(3, '0')}`);
  const records = new Map(ids.map((id, i) => missing(id, daysAgo(31 + i))));
  const fresh = Array.from({ length: 250 }, (_, i) => `com.new.${i}`);
  const due = dueBundleIDs(records, [...ids, ...fresh], { now: NOW.getTime(), config });
  assert.equal(due.filter((id) => id.startsWith('com.new.')).length, 250);
  const rechecks = due.filter((id) => id.startsWith('com.old.'));
  assert.equal(rechecks.length, 200);
  assert.equal(rechecks[0], 'com.old.299');
  assert.ok(!rechecks.includes('com.old.099'));
});

test('with many records the cap is a thirtieth of them', () => {
  const ids = Array.from({ length: 9000 }, (_, i) => `com.old.${i}`);
  const records = new Map(ids.map((id) => missing(id)));
  assert.equal(dueBundleIDs(records, ids, { now: NOW.getTime(), config }).length, 300);
});

test('requests hold at most 100 IDs and start 3.5 seconds apart', async () => {
  const api = lookupAPI({ us: Array.from({ length: 450 }, (_, i) => app(`com.a.${i}`)) });
  await run(api, Array.from({ length: 450 }, (_, i) => `com.a.${i}`));
  assert.deepEqual(api.requests.map((r) => r.bundleIds.length), [100, 100, 100, 100, 50]);
  assert.deepEqual(api.requests.slice(1).map((r, i) => r.at - api.requests[i].at >= 3500), [true, true, true, true]);
});

test('a 502 is retried once after 30 seconds', async () => {
  const api = lookupAPI({ us: [app('com.a.one')] }, (_, n) => (n === 1 ? new Response('bad', { status: 502 }) : undefined));
  const { records, stats } = await run(api, ['com.a.one']);
  assert.equal(api.requests.length, 2);
  assert.ok(api.requests[1].at - api.requests[0].at >= 30_000);
  assert.equal(records.get('com.a.one').status, 'ok');
  assert.deepEqual([stats.requests, stats.failed], [2, 0]);
});

test('a request failing twice leaves its records unchanged', async () => {
  const api = lookupAPI({}, () => new Response('bad', { status: 502 }));
  const before = new Map([found('com.a.old')]);
  const { records, stats } = await run(api, ['com.a.old', 'com.a.new'], before);
  assert.deepEqual(records, before);
  assert.ok(!records.has('com.a.new'), 'so it is due again next run');
  assert.equal(api.requests.length, 4, 'the id and the bundleId request, each twice, and no other storefront');
  assert.deepEqual([stats.requests, stats.found, stats.missing, stats.failed], [4, 0, 0, 2]);
  assert.deepEqual(stats.failures, ['HTTP 502']);
});

test('a failure in a later storefront writes no missing record', async () => {
  const api = lookupAPI({}, (request) => (request.country === 'jp' ? new Response('bad', { status: 502 }) : undefined));
  const { records } = await run(api, ['com.a.one']);
  assert.equal(records.size, 0);
});

test('an answer without results, not JSON, or a thrown fetch is a failure', async () => {
  for (const answer of [() => new Response('{"resultCount":0}'), () => new Response('<html>'), () => new Response('null'), () => { throw new TypeError('fetch failed'); }]) {
    const api = lookupAPI({}, answer);
    const before = new Map([found('com.a.old')]);
    const { records, stats } = await run(api, ['com.a.old'], before);
    assert.deepEqual(records, before);
    assert.deepEqual([stats.requests, stats.failed], [2, 1]);
  }
});

test('a host that asks twice to be left alone gets no more requests this run', async () => {
  const api = lookupAPI({}, () => new Response('slow down', { status: 429 }));
  const { records, stats } = await run(api, Array.from({ length: 450 }, (_, i) => `com.a.${i}`));
  assert.equal(api.requests.length, 2);
  assert.equal(records.size, 0);
  assert.equal(stats.failed, 1);
});

test('only allowlisted keys of the right type are stored', async () => {
  const extra = { releaseNotes: 'x', artworkUrl512: 'https://a/i.png', ipadScreenshotUrls: ['https://a/p.png'], supportedDevices: ['iPhone'], status: 'evil', key: 'evil', missingSince: 'evil', price: 'free', artistName: 5 };
  const kept = {
    artistId: 1, sellerName: 's', primaryGenreId: 6000, primaryGenreName: 'Business', genreIds: ['6000'], version: '1.0', minimumOsVersion: '15.0', releaseDate: '2020-01-01T00:00:00Z',
    currentVersionReleaseDate: '2021-01-01T00:00:00Z', currency: 'USD', averageUserRating: 4.5, userRatingCount: 3, contentAdvisoryRating: '4+', trackViewUrl: 'https://apps.apple.com/a', description: 'd', screenshotUrls: ['https://a/s.png'],
  };
  const api = lookupAPI({ us: [app('com.a.one', { trackId: 5, ...kept, ...extra })] });
  const { records } = await run(api, ['com.a.one']);
  assert.deepEqual(records.get('com.a.one'), { key: 'com.a.one', status: 'ok', checkedAt: NOW.toISOString(), firstFoundAt: NOW.toISOString(), storefront: 'us', trackId: 5, trackName: 'Name of com.a.one', ...kept });
  for (const key of Object.keys(records.get('com.a.one'))) assert.ok([...KEPT_KEYS, 'key', 'status', 'checkedAt', 'firstFoundAt', 'storefront'].includes(key), key);
});

test('an app the store stops returning gets missingSince and keeps its facts', async () => {
  const api = lookupAPI();
  const first = await run(api, ['com.a.old'], new Map([found('com.a.old', { trackName: 'Old' })]));
  const record = first.records.get('com.a.old');
  assert.deepEqual([record.status, record.trackName, record.missingSince, record.checkedAt], ['ok', 'Old', NOW.toISOString(), NOW.toISOString()]);
  assert.equal(first.stats.missing, 1);
  assert.equal(api.requests.length, 1, 'asked by id in its storefront only');

  const again = await run(lookupAPI(), ['com.a.old'], new Map([found('com.a.old', { missingSince: daysAgo(60) })]));
  assert.equal(again.records.get('com.a.old').missingSince, daysAgo(60), 'the first day stays');
});

test('one that comes back loses missingSince', async () => {
  const api = lookupAPI({ us: [app('com.a.old', { trackId: 7 })] });
  const { records } = await run(api, ['com.a.old'], new Map([found('com.a.old', { missingSince: daysAgo(60) })]));
  assert.ok(!('missingSince' in records.get('com.a.old')));
});

test('a bundle ID that could not go in a request is never asked', async () => {
  const api = lookupAPI();
  const { records } = await run(api, ['com.a,b', 'com.a&country=x', '', 'x'.repeat(300)]);
  assert.equal(api.requests.length, 0);
  assert.equal(records.size, 0);
});

test('a stop signal ends the lookup before the next request', async () => {
  const controller = new AbortController();
  const api = lookupAPI({}, () => { controller.abort(); });
  const { records } = await run(api, ['com.a.one'], new Map(), { stopSignal: controller.signal });
  assert.equal(api.requests.length, 1);
  assert.equal(records.size, 0);
});

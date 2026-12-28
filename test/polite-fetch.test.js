import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { inspect as show } from 'node:util';
import { validateConfig } from '../src/config.js';
import { createPoliteFetch, createHostRules } from '../src/polite-fetch.js';
import { inspect } from '../src/inspector.js';
import { openFactsStore } from '../src/facts-store.js';
import { createIpaReader, HostTroubleError, FileError } from '../src/ipa-reader.js';
import { fakeFetch, fakeClock, makeIpa } from './helpers/fake-host.js';

const configWith = (concurrency) => validateConfig({
  aggregateURL: 'https://fastsign.dev/repo.json',
  baseURL: 'https://example.github.io/x',
  identifierPrefix: 'io.github.example.x',
  ipaReads: { concurrency, delayMs: 250, timeoutMs: 1000 },
});
const config = configWith({ default: 1 });

const feed = 'https://feeds.example.com/apps.json';
const second = 'https://feeds.example.com/more.json';
const elsewhere = 'https://other.example.org/apps.json';
const BODY = Buffer.from('{"apps":[]}');
const LIMIT = { maxBytes: 1000 };
const DAY = 86_400_000;

const status = (code, headers = {}) => () => new Response(null, { status: code, headers });
const redirect = (location) => status(302, { location });
const noAnswer = (code = 'ENOTFOUND') => async () => { throw new TypeError('fetch failed', { cause: { code } }); };

/** A fetcher over the fake host, and what it did: each request's time and options, and every log line. */
function setup(files, { clock = fakeClock(), config: used = config, hostState = new Map(), checkInternet = async () => true, ...more } = {}) {
  const host = fakeFetch(files);
  const sent = [];
  const fetch = (url, init) => {
    sent.push({ url, at: clock.t - start, init });
    return host(url, init);
  };
  const start = clock.t;
  const messages = [];
  const get = createPoliteFetch({ fetch, config: used, hostState, clock, checkInternet, log: (m) => messages.push(m), ...more });
  return { get, sent, messages, clock, start, hostState };
}

test('resolves like limitedFetch, with the bot User-Agent and the caller headers', async () => {
  const { get, sent } = setup({ [feed]: BODY });
  const { response, url, data } = await get(feed, { ...LIMIT, headers: { 'If-None-Match': '"abc"', 'User-Agent': 'somebody' } });
  assert.equal(response.status, 200);
  assert.equal(url.href, feed);
  assert.deepEqual(data, BODY);
  assert.deepEqual(sent[0].init.headers, { 'if-none-match': '"abc"', 'user-agent': 'ipa-sources-bot' });
  assert.equal(sent[0].init.redirect, 'manual');
});

test('two requests to one host with concurrency 1 run one after the other, delayMs apart', async () => {
  const clock = fakeClock();
  let open = 0;
  let most = 0;
  const slow = async (r) => {
    most = Math.max(most, (open += 1));
    await clock.sleep(1000);
    open -= 1;
    return r.serve(BODY);
  };
  const { get, sent } = setup({ [feed]: slow, [second]: slow }, { clock });
  await Promise.all([get(feed, LIMIT), get(second, LIMIT)]);
  assert.equal(most, 1);
  assert.deepEqual(sent.map((r) => r.at), [0, 1000]);

  const quick = setup({ [feed]: BODY, [second]: BODY });
  await Promise.all([quick.get(feed, LIMIT), quick.get(second, LIMIT)]);
  assert.deepEqual(quick.sent.map((r) => r.at), [0, 250], 'delayMs apart');
});

test('the concurrency of a host is its own', async () => {
  const clock = fakeClock();
  let open = 0;
  let most = 0;
  const slow = async (r) => {
    most = Math.max(most, (open += 1));
    await clock.sleep(1000);
    open -= 1;
    return r.serve(BODY);
  };
  const third = 'https://feeds.example.com/third.json';
  const { get } = setup({ [feed]: slow, [second]: slow, [third]: slow }, { clock, config: configWith({ 'feeds.example.com': 2, default: 1 }) });
  await Promise.all([get(feed, LIMIT), get(second, LIMIT), get(third, LIMIT)]);
  assert.equal(most, 2);
});

test('a 429 with Retry-After: 120 pauses that host 120 s and no other, then tries again', async () => {
  let refusals = 0;
  const { get, sent, messages } = setup({
    [feed]: (r) => (refusals++ === 0 ? status(429, { 'retry-after': '120' })() : r.serve(BODY)),
    [second]: BODY,
    [elsewhere]: BODY,
  });
  const results = await Promise.all([get(feed, LIMIT), get(second, LIMIT), get(elsewhere, LIMIT)]);
  assert.deepEqual(results.map((r) => r.response.status), [200, 200, 200]);
  const times = (url) => sent.filter((r) => r.url === url).map((r) => r.at);
  assert.equal(times(elsewhere)[0], 0);
  assert.ok(times(feed)[1] >= 120_000 && times(second)[0] >= 120_000, `${times(feed)} ${times(second)}`);
  assert.ok(messages.includes('Pausing feeds.example.com for 120 s (HTTP 429).'));
});

test('a host still refusing after giveUpAfterMinutes is skipped for the run', async () => {
  const { get, sent, clock, start, hostState } = setup({ [feed]: status(503), [second]: BODY });
  await assert.rejects(get(feed, LIMIT), (error) => error instanceof HostTroubleError && error.status === 503 && error.message === `${feed}: HTTP 503`);
  assert.ok(clock.t - start >= 60 * 60_000);
  const requests = sent.length;
  await assert.rejects(get(second, LIMIT), /skipped for the rest of this run/);
  assert.equal(sent.length, requests);
  assert.equal(hostState.size, 0, 'a refusal never marks a host unreachable');
});

test('a host in hostState is not requested until it is due, and is cleared when it answers', async () => {
  const clock = fakeClock();
  const record = { reason: 'ENOTFOUND', since: '2026-12-20T00:00:00.000Z', nextCheckAt: new Date(clock.t + DAY).toISOString() };
  const { get, sent, messages, hostState } = setup({ [feed]: BODY }, { clock, hostState: new Map([['feeds.example.com', record]]) });
  await assert.rejects(get(feed, LIMIT), (error) => error instanceof HostTroubleError && /unreachable from here/.test(error.message));
  assert.equal(sent.length, 0);
  clock.t += 2 * DAY;
  assert.equal((await get(feed, LIMIT)).response.status, 200);
  assert.equal(hostState.size, 0);
  assert.deepEqual(messages, ['feeds.example.com answers again.']);
});

test('a host that never answers while the internet works is marked unreachable', async () => {
  const { get, sent, clock, messages, hostState } = setup({ [feed]: noAnswer() });
  await assert.rejects(get(feed, LIMIT), (error) => error instanceof HostTroubleError && error.message === `${feed}: ENOTFOUND`);
  assert.equal(sent.length, 3);
  assert.equal(Date.parse(hostState.get('feeds.example.com').nextCheckAt) - clock.t, 7 * DAY);
  assert.ok(messages.some((m) => /^feeds\.example\.com is unreachable from here \(ENOTFOUND\)/.test(m)));
});

test('no internet: retries every minute, then stops asking any host', async () => {
  const { get, sent, clock, start, messages, hostState } = setup({ [feed]: noAnswer(), [elsewhere]: noAnswer() }, { checkInternet: async () => false });
  const results = await Promise.allSettled([get(feed, LIMIT), get(elsewhere, LIMIT)]);
  assert.deepEqual(results.map((r) => r.status), ['rejected', 'rejected']);
  const minutes = (clock.t - start) / 60_000;
  assert.ok(minutes >= 15 && minutes < 20, `stopped after ${minutes} min`);
  assert.ok(messages.some((m) => /internet looks down/.test(m)));
  assert.equal(hostState.size, 0);
  const requests = sent.length;
  await assert.rejects(get('https://third.example.net/a.json', LIMIT), /internet is down/);
  assert.equal(sent.length, requests);
});

test('an answer the rules do not act on comes back as it is, asked once', async () => {
  const { get, sent } = setup({ [feed]: status(404), [second]: status(500), [elsewhere]: status(304) });
  for (const [url, code] of [[feed, 404], [second, 500], [elsewhere, 304]]) {
    const { response, data } = await get(url, LIMIT);
    assert.equal(response.status, code);
    assert.equal(data, null);
  }
  assert.equal(sent.length, 3);
});

test('a body over maxBytes gives data: null', async () => {
  const { get } = setup({ [feed]: BODY });
  const { response, data } = await get(feed, { maxBytes: BODY.length - 1 });
  assert.equal(response.status, 200);
  assert.equal(data, null);
});

test('maxBytes must be given: downloads are untrusted', async () => {
  const { get, sent } = setup({ [feed]: BODY });
  await assert.rejects(get(feed), TypeError);
  assert.equal(sent.length, 0);
});

test('more redirects than maxHops stop at the last one', async () => {
  const hop = (n) => `https://feeds.example.com/${n}`;
  const { get, sent } = setup({ [hop(0)]: redirect(hop(1)), [hop(1)]: redirect(hop(2)), [hop(2)]: redirect(hop(3)), [hop(3)]: BODY });
  const { response, url, data } = await get(hop(0), { ...LIMIT, maxHops: 2 });
  assert.equal(response.status, 302);
  assert.equal(url.href, hop(2));
  assert.equal(data, null);
  assert.deepEqual(sent.map((r) => r.url), [hop(0), hop(1), hop(2)]);
});

test('the rules of the host a redirect leads to apply', async () => {
  const followed = setup({ [feed]: redirect(elsewhere), [elsewhere]: BODY });
  assert.deepEqual((await followed.get(feed, LIMIT)).data, BODY);

  const record = { reason: 'x', since: '2026-12-20T00:00:00.000Z', nextCheckAt: '2027-02-01T00:00:00.000Z' };
  const blocked = setup({ [feed]: redirect(elsewhere), [elsewhere]: BODY }, { hostState: new Map([['other.example.org', record]]) });
  await assert.rejects(blocked.get(feed, LIMIT), /unreachable from here/);
  assert.deepEqual(blocked.sent.map((r) => r.url), [feed]);
});

test('an http:// URL is refused, and a redirect to one is not followed', async () => {
  const insecure = 'http://feeds.example.com/apps.json';
  const { get, sent } = setup({ [feed]: redirect(insecure), [insecure]: BODY });
  await assert.rejects(get(insecure, LIMIT), (error) => error instanceof FileError && /not an HTTPS URL/.test(error.message));
  await assert.rejects(get('not a URL', LIMIT), /not an HTTPS URL/);
  assert.equal(sent.length, 0);
  assert.equal((await get(feed, LIMIT)).response.status, 302);
  assert.deepEqual(sent.map((r) => r.url), [feed]);
});

test('with a label, no log line or error holds the URL or host', async () => {
  const secret = (name) => `https://${name}.secret-host.test/private-path/feed.json`;
  const failsNamingIt = async () => {
    const cause = Object.assign(new Error('getaddrinfo ENOTFOUND down.secret-host.test'), { hostname: 'down.secret-host.test' });
    throw new TypeError(`Failed to fetch ${secret('down')}`, { cause });
  };
  const files = {
    [secret('down')]: failsNamingIt,
    [secret('busy')]: status(429),
    [secret('broken')]: redirect('https://[secret-host.test/private-path'),
    [secret('moved')]: redirect(secret('busy')),
    [secret('back')]: BODY,
  };
  const clock = fakeClock();
  const due = { reason: `HEAD: ${secret('back')}`, since: '2026-12-01T00:00:00.000Z', nextCheckAt: '2026-12-02T00:00:00.000Z' };
  const held = { reason: `HEAD: ${secret('held')}`, since: '2026-12-21T00:00:00.000Z', nextCheckAt: '2027-02-01T00:00:00.000Z' };
  const { get, messages } = setup(files, { clock, hostState: new Map([['back.secret-host.test', due], ['held.secret-host.test', held]]) });
  const errors = [];
  const urls = [secret('down'), secret('busy'), secret('busy'), secret('broken'), secret('moved'), secret('back'), secret('held'), 'http://plain.secret-host.test/private-path', 'secret-host.test/private-path'];
  for (const url of urls) await get(url, { ...LIMIT, label: 'feed some-bridge' }).catch((error) => errors.push(error));

  assert.equal(errors.length, urls.length - 1);
  assert.ok(messages.some((m) => /^Pausing feed some-bridge /.test(m)));
  assert.ok(messages.some((m) => /^Skipping feed some-bridge /.test(m)));
  assert.ok(messages.some((m) => /^feed some-bridge is unreachable/.test(m)));
  assert.ok(messages.includes('feed some-bridge answers again.'));
  for (const error of errors) assert.match(error.message, /^feed some-bridge: /);
  for (const text of [...messages, ...errors.map((error) => show(error, { depth: 10 }))]) {
    assert.doesNotMatch(text, /secret-host|private-path/);
  }
});

test('IPA inspection and get share one pause when given the same host rules', async () => {
  const clock = fakeClock();
  const ipa = 'https://feeds.example.com/App.ipa';
  let refusals = 0;
  const fetch = fakeFetch({ [feed]: (r) => (refusals++ === 0 ? status(429, { 'retry-after': '120' })() : r.serve(BODY)), [ipa]: makeIpa() });
  const times = [];
  const timed = (url, init) => {
    times.push({ url, at: clock.t });
    return fetch(url, init);
  };
  const store = openFactsStore(join(mkdtempSync(join(tmpdir(), 'ipa-facts-')), 'ipa-facts'));
  let inspecting;
  const rules = createHostRules({ config, clock, log: () => { inspecting ??= inspect([ipa], { store, readIpa: createIpaReader({ fetch: timed, now: clock.now }), config, clock, rules }); } });
  const get = createPoliteFetch({ fetch: timed, config, clock, rules });
  const start = clock.t;
  await get(feed, LIMIT);
  const summary = await inspecting;
  assert.equal(summary.ok, 1);
  assert.ok(times.filter((r) => r.url === ipa).every((r) => r.at - start >= 120_000));
});

test('IPA inspection reports a host the shared rules already gave up on, and leaves it alone', async () => {
  const clock = fakeClock();
  const ipa = 'https://feeds.example.com/App.ipa';
  const rules = createHostRules({ config, clock });
  const get = createPoliteFetch({ fetch: fakeFetch({ [feed]: status(429) }), config, clock, rules });
  await assert.rejects(get(feed, LIMIT), HostTroubleError);
  const fetch = fakeFetch({ [ipa]: makeIpa() });
  const store = openFactsStore(join(mkdtempSync(join(tmpdir(), 'ipa-facts-')), 'ipa-facts'));
  const summary = await inspect([ipa], { store, readIpa: createIpaReader({ fetch, now: clock.now }), config, clock, rules });
  assert.equal(fetch.requests.length, 0);
  assert.deepEqual(summary.skippedHosts, [{ host: 'feeds.example.com', reason: 'HTTP 429', notRead: 1 }]);
  assert.equal(summary.notAttempted, 1);
});

test('a redirect on the way to a refusal does not start the backoff over', async () => {
  let refusals = 0;
  const { get, sent } = setup({
    [feed]: redirect(second),
    // Lets a fetcher that never gives up finish, so that the test can fail.
    [second]: (r) => ((refusals += 1) > 100 ? r.serve(BODY) : status(429)()),
  });
  await assert.rejects(get(feed, LIMIT), (error) => error instanceof HostTroubleError && error.status === 429);
  assert.ok(sent.length < 30, `${sent.length} requests`);
});

test('get: a host that answered and then stops answering is skipped for the run, with nothing saved', async () => {
  const hostState = new Map();
  const files = { [feed]: BODY, [second]: noAnswer() };
  const { get, sent, messages } = setup(files, { hostState });
  await get(feed, LIMIT);
  await assert.rejects(get(second, LIMIT), (error) => error instanceof HostTroubleError && error.message === `${second}: ENOTFOUND`);
  assert.equal(sent.length, 4);
  await assert.rejects(get(feed, LIMIT), /skipped for the rest of this run/);
  assert.equal(sent.length, 4);
  assert.equal(hostState.size, 0);
  assert.ok(messages.some((m) => /^Skipping feeds\.example\.com for the rest of this run/.test(m)));

  const next = setup({ [feed]: BODY }, { hostState });
  assert.equal((await next.get(feed, LIMIT)).response.status, 200);
});

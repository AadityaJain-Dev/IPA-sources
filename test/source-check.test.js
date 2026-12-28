// `npm run source:check`: one feed against the slug rules, the feed format and what is published (docs/design.md
// "source:check"). Everything is served by a fake fetch, and every test asserts which hosts were asked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs, { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { main, robotsAllows } from '../src/source-check.js';
import { fakeClock, fakeFetch } from './helpers/fake-host.js';

const BASE = 'https://site.example';
const AGGREGATE = 'https://aggregate.example/repo.json';
const FEED = 'https://feed.example/apps.json';
const IPA = Buffer.from('PK\u0003\u0004 the rest of a zip');
const CACHE = fileURLToPath(new URL('../.cache', import.meta.url));

const WRITERS = ['appendFile', 'copyFile', 'cp', 'createWriteStream', 'mkdir', 'mkdtemp', 'open', 'rename', 'rm', 'writeFile'];

/** Records every write call under .cache/ made by this process. Other test files use that folder too, so its
 * contents can't be compared. */
function watchCache(t) {
  const written = [];
  for (const api of [fs, fs.promises]) {
    for (const name of WRITERS.flatMap((n) => [n, `${n}Sync`]).filter((n) => typeof api[n] === 'function')) {
      const real = api[name];
      t.mock.method(api, name, (...args) => {
        const reads = name.startsWith('open') && (args[1] === undefined || args[1] === 'r' || args[1] === 0);
        const target = String(args[/^(copyFile|cp|rename)/.test(name) ? 1 : 0]);
        if (!reads && (resolve(target) + sep).startsWith(CACHE + sep)) written.push(`${name} ${target}`);
        return real.apply(api, args);
      });
    }
  }
  syncBuiltinESMExports();
  return () => {
    t.mock.restoreAll();
    syncBuiltinESMExports();
    return written;
  };
}

const KAMO = 'https://fastsign.dev/d/tok1/kamohacks/A.ipa';
const UTM = 'https://github.com/utmapp/UTM/releases/download/v1/UTM.ipa';
const OWN = (n) => `https://files.example/app-${n}.ipa`;

const app = (downloadURL, more = {}) => ({
  name: 'App',
  bundleIdentifier: 'com.example.app',
  developerName: 'Dev',
  localizedDescription: 'An app.',
  iconURL: 'https://files.example/icon.png',
  versions: [{ version: '1.0', date: '2026-12-01', size: 100, downloadURL }],
  ...more,
});

const feed = (apps, more = {}) => ({ name: 'Cool Apps', identifier: 'com.cool.apps', apps, ...more });

const SOURCES = {
  sources: [
    { slug: 'apptesters-ipa-repo', name: 'AppTesters', kind: 'repository', match: [{ github: 'apptesters-org/AppTesters_Repo' }] },
    { slug: 'kamohacks', name: '@kamohacks', kind: 'telegram', match: [{ telegram: 'kamohacks' }] },
  ],
};

const json = (value) => Buffer.from(JSON.stringify(value));

/** The published site: `files` is slug → download URLs. */
function site(files = { kamohacks: [KAMO], 'github-utmapp': [UTM] }) {
  const served = { [`${BASE}/index.json`]: json({ sources: Object.keys(files).map((slug) => ({ slug })) }) };
  for (const [slug, urls] of Object.entries(files)) {
    served[`${BASE}/sources/${slug}.json`] = json({ apps: urls.map((url) => ({ versions: [{ downloadURL: url }] })) });
  }
  return served;
}

async function check(t, { args = [FEED], doc = feed([app(OWN(1))]), feeds = '{}', files = {}, base, trust = {} } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'source-check-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'feeds.json'), feeds);
  writeFileSync(join(dir, 'sources.json'), JSON.stringify(SOURCES));
  writeFileSync(join(dir, 'trust.json'), JSON.stringify(trust));
  if (base !== undefined) writeFileSync(join(dir, 'base.json'), base);
  const ipas = Object.fromEntries((doc.apps ?? []).flatMap((a) => (a.versions ?? []).map((v) => [v.downloadURL, IPA])));
  const fetch = fakeFetch({
    ...ipas,
    ...site(),
    [AGGREGATE]: json({ apps: [app(KAMO)] }),
    [FEED]: json(doc),
    ...files,
  });
  let report = '';
  const cacheWrites = watchCache(t);
  const code = await main(base === undefined ? args : ['--changed', join(dir, 'base.json')], {
    fetch,
    clock: fakeClock(),
    write: (text) => { report += text; },
    feedsPath: join(dir, 'feeds.json'),
    sourcesPath: join(dir, 'sources.json'),
    trustPath: join(dir, 'trust.json'),
    configOverrides: { baseURL: BASE, aggregateURL: AGGREGATE },
  });
  assert.deepEqual(cacheWrites(), [], 'wrote under .cache/');
  const hosts = new Set(fetch.requests.map((r) => new URL(r.url).hostname));
  const ipaHosts = Object.keys(ipas).map((url) => new URL(url).hostname);
  const allowed = new Set(['feed.example', 'aggregate.example', 'site.example', ...ipaHosts]);
  assert.deepEqual([...hosts].filter((host) => !allowed.has(host)), [], 'asked an unexpected host');
  return { code, report, requests: fetch.requests };
}

test('a good feed passes and gets a slug suggested from its name', async (t) => {
  const { code, report } = await check(t);
  assert.equal(code, 0, report);
  assert.match(report, /passed/i);
  assert.match(report, /`cool-apps`/);
});

test('Entries already published in a Developer Source stay there, and the check passes', async (t) => {
  const { code, report } = await check(t, { doc: feed([app(UTM), app(OWN(1))]) });
  assert.equal(code, 0, report);
  assert.match(report, /\| github-utmapp \| 1 \| 0 \|/);
  assert.match(report, /stay/i);
  assert.match(report, /\| cool-apps \| 0 \| 1 \|/);
});

test('a new Source with no Trust Level is a warning, and one with a level is not', async (t) => {
  const unrated = await check(t);
  assert.equal(unrated.code, 0, unrated.report);
  assert.match(unrated.report, /`cool-apps` has no Trust Level in trust\.json/);
  const rated = await check(t, { args: [FEED, '--slug', 'cool-apps'], trust: { 'cool-apps': { level: 'standard' } } });
  assert.doesNotMatch(rated.report, /no Trust Level/);
});

test('no Trust Level warning when every Entry lands in another Source', async (t) => {
  const { report } = await check(t, { doc: feed([app(UTM)]) });
  assert.doesNotMatch(report, /no Trust Level/);
});

test('an Entry the Aggregate Repo has and nothing names goes to Unclassified', async (t) => {
  const url = 'https://catbox.example/x.ipa';
  const { report } = await check(t, { doc: feed([app(url)]), files: { [AGGREGATE]: json({ apps: [app(url)] }) } });
  assert.match(report, /\| unclassified \| 0 \| 1 \|/);
});

test('a slug that breaks a rule fails and the report suggests one from the name', async (t) => {
  const { code, report } = await check(t, { args: [FEED, '--slug', 'ipa-repo'] });
  assert.equal(code, 1);
  assert.match(report, /generic/);
  assert.match(report, /`cool-apps`/);
});

test('a feed whose URL is already in feeds.json fails', async (t) => {
  const { code, report } = await check(t, { feeds: JSON.stringify({ 'some-feed': `${FEED}#x` }) });
  assert.equal(code, 1);
  assert.match(report, /already listed.*some-feed/i);
});

test('the line being added is not a duplicate of itself', async (t) => {
  const { code, report } = await check(t, { args: [FEED, '--slug', 'cool-apps'], feeds: JSON.stringify({ 'cool-apps': FEED }) });
  assert.equal(code, 0, report);
});

test('a feed whose identifier a listed feed has fails', async (t) => {
  const other = 'https://feed.example/other.json';
  const { code, report } = await check(t, {
    feeds: JSON.stringify({ 'other-feed': other }),
    files: { [other]: json(feed([app(OWN(2))])) },
  });
  assert.equal(code, 1);
  assert.match(report, /identifier.*other-feed/i);
});

test('a document that is not a feed fails', async (t) => {
  for (const body of [json({ news: [] }), Buffer.from('<!DOCTYPE html><title>Just a moment...</title>'), Buffer.from('nope'), json(feed([]))]) {
    const { code, report } = await check(t, { files: { [FEED]: body } });
    assert.equal(code, 1, report);
    assert.match(report, /feed/i);
  }
});

test('plain HTTP fails before anything is asked', async (t) => {
  const { code, requests } = await check(t, { args: ['http://feed.example/apps.json'] });
  assert.equal(code, 1);
  assert.equal(requests.length, 0);
});

test('a robots.txt that disallows the feed fails, and the feed is not fetched', async (t) => {
  const { code, report, requests } = await check(t, { files: { 'https://feed.example/robots.txt': Buffer.from('User-agent: *\nDisallow: /\n') } });
  assert.equal(code, 1);
  assert.match(report, /robots\.txt/);
  assert.ok(!requests.some((r) => r.url === FEED));
});

test('a network failure is reported as one, never as a pass', async (t) => {
  for (const url of [FEED, AGGREGATE, `${BASE}/index.json`, `${BASE}/sources/kamohacks.json`]) {
    const { code, report } = await check(t, { files: { [url]: () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } }); } } });
    assert.equal(code, 1, url);
    assert.match(report, /ECONNRESET/, url);
  }
});

test('a sources.json slug passes when the Entries belong to that Source', async (t) => {
  const { code, report } = await check(t, { args: [FEED, '--slug', 'kamohacks'], doc: feed([app(KAMO), app(OWN(1))]) });
  assert.equal(code, 0, report);
});

test('a sources.json slug fails when the Entries belong elsewhere, and says where', async (t) => {
  const { code, report } = await check(t, { args: [FEED, '--slug', 'apptesters-ipa-repo'], doc: feed([app(KAMO)]) });
  assert.equal(code, 1);
  assert.match(report, /kamohacks/);
});

test('a feed that is mostly a named Source must keep its slug', async (t) => {
  const { code, report } = await check(t, { args: [FEED, '--slug', 'cool-apps'], doc: feed([app(KAMO)]) });
  assert.equal(code, 1);
  assert.match(report, /`kamohacks`, which keeps its slug/);
  // Without --slug, the slug to use is the Source's own, not one from the name.
  assert.match((await check(t, { doc: feed([app(KAMO)]) })).report, /Checked as: `kamohacks`, the existing slug/);
});

test('apps the build would drop are warnings', async (t) => {
  const { code, report } = await check(t, { doc: feed([app(OWN(1)), app(OWN(2), { name: 'Broken', iconURL: undefined, bundleIdentifier: 'com.example.broken' }), app(OWN(3), { bundleIdentifier: undefined })]) });
  assert.equal(code, 0, report);
  assert.match(report, /Broken.*iconURL/);
  assert.match(report, /1 .*without a bundleIdentifier/);
});

test('only 3 IPAs are read, with one partial request each', async (t) => {
  const { requests } = await check(t, { doc: feed([1, 2, 3, 4, 5].map((n) => app(OWN(n)))) });
  const reads = requests.filter((r) => r.url.endsWith('.ipa'));
  assert.equal(reads.length, 3);
  assert.ok(reads.every((r) => r.range === 'bytes=0-3'));
});

test('a feed none of whose IPAs can be read fails', async (t) => {
  const { code, report } = await check(t, { files: { [OWN(1)]: Buffer.from('<html>log in</html>') } });
  assert.equal(code, 1);
  assert.match(report, /IPA/);
});

test('more than 1,000 unread IPAs need a seed', async (t) => {
  const many = (n) => feed(Array.from({ length: n }, (_, i) => app(OWN(i))));
  const over = await check(t, { doc: many(1001) });
  assert.equal(over.code, 0, over.report);
  assert.match(over.report, /needs a seed/i);
  assert.doesNotMatch((await check(t, { doc: many(1000) })).report, /needs a seed/i);
});

test('a published URL is not unread, whatever its fastsign token', async (t) => {
  const { report } = await check(t, { args: [FEED, '--slug', 'kamohacks'], doc: feed([app(KAMO.replace('tok1', 'tok2'))]) });
  assert.match(report, /Unread IPAs: 0/);
});

test('text from the feed cannot break out of the report', async (t) => {
  const { report } = await check(t, { doc: feed([app(OWN(1))], { name: 'X\n::set-output name=a::b\n# @someone', identifier: 'a\n::error::x' }) });
  assert.doesNotMatch(report, /^::/m);
  assert.doesNotMatch(report, /@someone/);
});

test('--changed checks each added or changed public line, and skips private ones with a note', async (t) => {
  const old = 'https://feed.example/old.json';
  const { code, report, requests } = await check(t, {
    base: JSON.stringify({ 'old-feed': old }),
    feeds: JSON.stringify({ 'cool-apps': FEED, 'hidden-feed': 'private', 'old-feed': old }),
    files: { [old]: json(feed([app(OWN(9))], { identifier: 'old' })) },
  });
  assert.equal(code, 0, report);
  assert.match(report, /hidden-feed.*private/);
  assert.equal(report.match(/^## source:check/gm).length, 1);
  assert.equal(requests.filter((r) => r.url === FEED).length, 1);
});

test('--changed reports a private line without asking anything, and does nothing when no line changed', async (t) => {
  const added = await check(t, { base: '{}', feeds: JSON.stringify({ 'hidden-feed': 'private' }) });
  assert.equal(added.code, 0);
  assert.match(added.report, /hidden-feed.*private/);
  assert.equal(added.requests.length, 0);

  const same = await check(t, { base: '{"cool-apps":"https://feed.example/apps.json"}', feeds: JSON.stringify({ 'cool-apps': FEED }) });
  assert.equal(same.code, 0);
  assert.equal(same.requests.length, 0);
});

test('--changed fails when an added line fails', async (t) => {
  const { code, report } = await check(t, { base: '{}', feeds: JSON.stringify({ 'ipa-repo': FEED }) });
  assert.equal(code, 1);
  assert.match(report, /generic/);
});

test('--changed checks an added line under its own slug', async (t) => {
  const { code, report } = await check(t, { base: '{}', feeds: JSON.stringify({ 'cool-apps': FEED }) });
  assert.equal(code, 0, report);
  assert.match(report, /cool-apps/);
});

test('robots.txt: the longest rule of our group wins', () => {
  const robots = 'User-agent: *\nDisallow: /\n\nUser-agent: ipa-sources-bot\nDisallow: /private/\nDisallow: /*.tmp$\nAllow: /private/open';
  const allows = (path) => robotsAllows(robots, path, 'ipa-sources-bot');
  assert.equal(allows('/apps.json'), true);
  assert.equal(allows('/private/x'), false);
  assert.equal(allows('/private/open.json'), true);
  assert.equal(allows('/a/b.tmp'), false);
  assert.equal(allows('/a/b.tmp2'), true);
  assert.equal(robotsAllows('User-agent: *\nDisallow: /', '/a', 'ipa-sources-bot'), false);
  assert.equal(robotsAllows('User-agent: *\nDisallow:', '/a', 'ipa-sources-bot'), true);
});

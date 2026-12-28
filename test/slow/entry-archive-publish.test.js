// The build publishes, reads and prunes from the Entry archive (spec "Pipeline", the Entry archive).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { validateConfig } from '../../src/config.js';
import { runBuild, runSeed } from '../../src/pipeline.js';
import { openArchive, ENTRY_ARCHIVE_DIR } from '../../src/entry-archive.js';
import { factsKey, openFactsStore, FACTS_DIR } from '../../src/facts-store.js';
import { fakeFetch, fakeClock, makeIpa } from '../helpers/fake-host.js';
import { storeLines } from '../helpers/facts.js';

const DAY = 86_400_000;
const NOW = Date.parse('2026-12-22T03:00:00Z');
const temp = () => mkdtempSync(join(tmpdir(), 'archive-publish-'));
const read = (path) => JSON.parse(readFileSync(path, 'utf8'));

const settings = {
  aggregateURL: 'https://fastsign.dev/repo.json',
  baseURL: 'https://example.github.io/ipa-sources',
  identifierPrefix: 'io.github.example.ipa-sources',
  stripDescriptionPatterns: ['\\s*Get pinged when any of your tweaks update\\. Free on Discord:\\s*https://discord\\.gg/mnJjP5qJRC\\s*$'],
  ipaReads: { maxPerRun: 1000, concurrency: { default: 2 }, delayMs: 0, timeoutMs: 5000, maxTries: 3, pruneAfterDays: 30 },
  ignoredLibraries: ['libsubstrate'],
  makers: ['ipavault'],
};
const config = validateConfig(structuredClone(settings));
// Their own Sources, so a change to sources.json does not change what these tests build.
const sourcesFile = {
  sources: [
    { slug: 'ipavault', name: '@ipavault', kind: 'telegram', match: [{ telegram: 'ipavault' }] },
    { slug: 'kamohacks', name: '@kamohacks', kind: 'telegram', match: [{ telegram: 'kamohacks' }] },
    { slug: 'apptesters', name: 'AppTesters', kind: 'repository', match: [{ github: 'apptesters-org/AppTesters_Repo' }] },
    { slug: 'tubevault', name: 'TubeVault', kind: 'website', match: [{ host: 'repo.ballermc.com' }] },
  ],
};

/**
 * One build on day `day`, with `apps` as the Aggregate Repo and `files` as what the hosts serve. `out` is kept between
 * builds, as the publish folder and state are.
 */
async function build(out, day, apps, files = {}, options = {}) {
  const at = NOW + day * DAY;
  const fetch = fakeFetch({ [config.aggregateURL]: () => new Response(JSON.stringify({ name: 'Test', apps }), { status: 200 }), ...files });
  const result = await runBuild({ config, out, sourcesFile, iconsDir: temp(), fetch, clock: fakeClock(at), now: () => new Date(at), ...options });
  return { ...result, fetch };
}

const sourceFile = (out, slug) => read(join(out, 'site', 'sources', `${slug}.json`));
/** Every published download URL of one Source File. */
const published = (out, slug) => sourceFile(out, slug).apps.flatMap((app) => app.versions.map((v) => v.downloadURL));
const archiveLines = (out) => storeLines(join(out, '_state', ENTRY_ARCHIVE_DIR)).map((line) => JSON.parse(line));
const facts = (out) => new Map(storeLines(join(out, '_state', FACTS_DIR)).map((line) => JSON.parse(line)).map((r) => [factsKey(r.url), r]));

const url = (n) => `https://github.com/apptesters-org/AppTesters_Repo/releases/download/v1/app${n}.ipa`;
const entry = (n, extra = {}) => ({ name: `App ${n}`, bundleIdentifier: `com.example.app${n}`, developerName: 'Dev', localizedDescription: `About app ${n}.`, iconURL: 'https://example.com/icon.png', version: '1.0', versionDate: '2026-12-01', size: 100, downloadURL: url(n), ...extra });
const ipa = (n, extra = {}) => makeIpa({ bundleID: `com.example.app${n}`, version: '1.0', build: '1', ...extra });
const FIRST_TWO = { [url(1)]: ipa(1), [url(2)]: ipa(2) };

// ---- The output before and after ---------------------------------------------

const fixture = read(new URL('../fixtures/repo.json', import.meta.url));
const SNAPSHOT = new URL('../fixtures/published.snapshot.json', import.meta.url);

function fixtureFiles() {
  const files = {};
  for (const item of fixture.apps) {
    if (item.name === 'UTM') continue; // 404
    files[item.downloadURL] = makeIpa({ bundleID: item.bundleIdentifier, version: item.version, build: item.version, libraries: item.name === 'Spotify' ? ['EeveeSpotify.dylib'] : [], extensions: ['Widget'] });
  }
  return files;
}

/**
 * What the Entry archive could change in the published files: which apps and versions they list, under which IDs and
 * names, in which order, and each version's text from its Source. The Facts Summary above that text is left out, so a
 * change to its wording does not fail here.
 */
function snapshotOf(out) {
  const own = (text) => text.split('──────────\n').slice(1).join('──────────\n');
  const version = (v) => ({ version: v.version, buildVersion: v.buildVersion, date: v.date, downloadURL: v.downloadURL, size: v.size, minOSVersion: v.minOSVersion, text: own(v.localizedDescription) });
  const app = (a) => ({ name: a.name, bundleIdentifier: a.bundleIdentifier, developerName: a.developerName, iconURL: a.iconURL, versions: a.versions.map(version) });
  const index = read(join(out, 'site', 'index.json'));
  return {
    index: { aggregate: index.aggregate, sources: index.sources.map(({ slug, apps, entries, unverified }) => ({ slug, apps, entries, unverified })) },
    files: Object.fromEntries(readdirSync(join(out, 'site', 'sources')).sort().map((name) => {
      const file = read(join(out, 'site', 'sources', name));
      return [name, { identifier: file.identifier, apps: file.apps.map(app) }];
    })),
  };
}

test('with an empty Entry archive the fixture build publishes what it did before the archive', async () => {
  const out = temp();
  await build(out, 0, fixture.apps, fixtureFiles());
  // Written by the code before the archive. Regenerate only for an intended change: UPDATE_SNAPSHOT=1 npm run test:slow.
  if (process.env.UPDATE_SNAPSHOT) writeFileSync(SNAPSHOT, `${JSON.stringify(snapshotOf(out), null, 2)}\n`);
  assert.deepEqual(JSON.parse(JSON.stringify(snapshotOf(out))), read(SNAPSHOT));
});

test('the same repo.json the next day publishes the same files, byte for byte', async () => {
  const out = temp();
  const bytes = () => readdirSync(join(out, 'site', 'sources')).sort().map((name) => [name, readFileSync(join(out, 'site', 'sources', name), 'utf8')]);
  await build(out, 0, fixture.apps, fixtureFiles());
  const first = bytes();
  const second = await build(out, 1, fixture.apps, fixtureFiles());
  assert.deepEqual(bytes(), first);
  assert.match(second.report, /Entries published only from the archive[^\n]*: 0$/m);
});

// ---- The archive ---------------------------------------------------------------

test('each build keeps every listed Entry, raw, with where it was listed', async () => {
  const out = temp();
  const promo = entry(1, { localizedDescription: 'About app 1.\nGet pinged when any of your tweaks update. Free on Discord: https://discord.gg/mnJjP5qJRC' });
  await build(out, 0, [promo, entry(2)], FIRST_TWO);
  const lines = archiveLines(out).sort((a, b) => a.from.aggregate - b.from.aggregate);
  assert.deepEqual(lines.map((l) => [l.key, l.firstSeen, l.lastSeen, l.from]), [
    [url(1), '2026-12-22', '2026-12-22', { aggregate: 0 }],
    [url(2), '2026-12-22', '2026-12-22', { aggregate: 1 }],
  ]);
  assert.deepEqual(lines[0].entry, promo, 'before cleaning');
});

test('an Entry missing from the next repo.json stays published, and the report counts it', async () => {
  const out = temp();
  await build(out, 0, [entry(1), entry(2)], FIRST_TWO);
  const later = await build(out, 1, [entry(2)], FIRST_TWO);
  assert.deepEqual(published(out, 'apptesters').sort(), [url(1), url(2)]);
  assert.equal(sourceFile(out, 'apptesters').apps.length, 2);
  assert.match(later.report, /Entries published only from the archive[^\n]*: 1 \(apptesters 1\)$/m);
  assert.equal(later.index.aggregate.entries, 1, 'the Aggregate Repo count stays repo.json\'s');
  assert.equal(later.index.sources.find((s) => s.slug === 'apptesters').entries, 2);
  assert.deepEqual(archiveLines(out).find((l) => l.key === url(1)).lastSeen, '2026-12-22', 'not listed, so not seen');
});

test('once its IPA is unreadable an Entry only the archive has is not published, and comes back after a good recheck', async () => {
  const out = temp();
  // url(1) is never served: failed on days 0 and 1, unreadable on day 3 (maxTries 3).
  await build(out, 0, [entry(1), entry(2)], { [url(2)]: ipa(2) });
  await build(out, 1, [entry(2)], { [url(2)]: ipa(2) });
  assert.ok(published(out, 'apptesters').includes(url(1)), 'failed is not unreadable');
  const third = await build(out, 3, [entry(2)], { [url(2)]: ipa(2) });
  assert.equal(facts(out).get(url(1)).status, 'unreadable');
  assert.deepEqual(published(out, 'apptesters'), [url(2)]);
  assert.match(third.report, /Entries published only from the archive[^\n]*: 0$/m);

  const rechecked = await build(out, 11, [entry(2)], FIRST_TWO);
  assert.equal(facts(out).get(url(1)).status, 'ok');
  assert.deepEqual(published(out, 'apptesters').sort(), [url(1), url(2)]);
  assert.match(rechecked.report, /Entries published only from the archive[^\n]*: 1 \(apptesters 1\)$/m);
});

test('a listed Entry whose IPA is unreadable stays published with its warning, as before the archive', async () => {
  const out = temp();
  openFactsStore(join(out, '_state', FACTS_DIR)).append({ url: url(1), status: 'unreadable', reason: 'HTTP 404', tries: 3, lastTriedAt: new Date(NOW - DAY).toISOString(), nextTryAt: new Date(NOW + 30 * DAY).toISOString() });
  await build(out, 0, [entry(1)]);
  assert.deepEqual(published(out, 'apptesters'), [url(1)]);
  assert.match(sourceFile(out, 'apptesters').apps[0].localizedDescription, /Could not be verified/);
});

test('the records of archived Entries, unreadable ones too, are never pruned', async () => {
  const out = temp();
  await build(out, 0, [entry(1), entry(2)], { [url(2)]: ipa(2) });
  await build(out, 1, [entry(3)], { [url(2)]: ipa(2) });
  await build(out, 3, [entry(3)]);
  await build(out, 4, [entry(3)]);
  const last = await build(out, 40, [entry(3)]);
  assert.equal(facts(out).get(url(1)).status, 'unreadable');
  assert.equal(facts(out).get(url(2)).status, 'ok');
  for (const record of facts(out).values()) assert.equal(record.missingSince, undefined);
  assert.equal(last.run.pruned.archived, 0);
});

test('a never-read IPA of an Entry only the archive has is read within the budget', async () => {
  const out = temp();
  await build(out, 0, [entry(1), entry(2)], FIRST_TWO, { budget: 0 });
  assert.equal(facts(out).size, 0);
  const second = await build(out, 1, [entry(2)], FIRST_TWO, { budget: 5 });
  assert.equal(second.run.inspection.ok, 2);
  assert.equal(facts(out).get(url(1)).status, 'ok');
  assert.equal(second.run.sources.reduce((sum, s) => sum + s.unverified, 0), 0);
});

test('the same IPA under a new fastsign token the next day stays one line and is not read again', async () => {
  const out = temp();
  const tg = (token) => `https://fastsign.dev/d/${token}/ipavault/app1.ipa`;
  await build(out, 0, [entry(1, { downloadURL: tg('tokenone') })], { [tg('tokenone')]: ipa(1) });
  const second = await build(out, 1, [entry(1, { downloadURL: tg('tokentwo') })], { [tg('tokentwo')]: ipa(1) });
  assert.equal(second.run.inspection.total, 0);
  // The App Store lookup failed in the first run, so it is asked again.
  assert.deepEqual(second.fetch.requests.map((r) => r.url).filter((u) => !u.startsWith('https://itunes.apple.com/')), [config.aggregateURL]);
  const lines = archiveLines(out);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].entry.downloadURL, tg('tokentwo'), 'the newest real URL');
  assert.deepEqual([lines[0].firstSeen, lines[0].lastSeen], ['2026-12-22', '2026-12-23']);
  assert.deepEqual(published(out, 'ipavault'), [tg('tokentwo')]);
});

test('Entries sharing a download URL are all published while listed; the archive keeps the first', async () => {
  const out = temp();
  // Unread, so each name is an app of its own.
  const twice = [entry(1), entry(1, { name: 'App 1 Lite' })];
  await build(out, 0, twice, {}, { budget: 0 });
  assert.deepEqual(sourceFile(out, 'apptesters').apps.map((a) => a.name).sort(), ['App 1', 'App 1 Lite']);
  assert.deepEqual(archiveLines(out).map((l) => l.entry.name), ['App 1']);
  await build(out, 1, [entry(2)], {}, { budget: 0 });
  assert.deepEqual(sourceFile(out, 'apptesters').apps.map((a) => a.name).sort(), ['App 1', 'App 2']);
});

test('a listed build wins a tie with one only the archive has', async () => {
  const out = temp();
  // The same version, build and date under another URL, as a re-upload would be.
  const again = 'https://github.com/apptesters-org/AppTesters_Repo/releases/download/v2/app1.ipa';
  const files = { [url(1)]: ipa(1), [again]: ipa(1) };
  await build(out, 0, [entry(1)], files);
  await build(out, 1, [entry(1, { downloadURL: again })], files);
  assert.deepEqual(published(out, 'apptesters'), [again]);
});

test('cleaning and excluded origins apply to Entries only the archive has', async () => {
  const out = temp();
  const tg = 'https://fastsign.dev/d/token/ipavault/app2.ipa';
  const noisy = entry(1, { localizedDescription: 'About app 1. Buy now!' });
  await build(out, 0, [noisy, entry(2, { downloadURL: tg })], { [url(1)]: ipa(1), [tg]: ipa(2) });

  const stricter = validateConfig({ ...structuredClone(settings), stripDescriptionPatterns: [' Buy now!$'], excludedOrigins: ['telegram:ipavault'] });
  await build(out, 1, [entry(3)], {}, { config: stricter });
  const apps = sourceFile(out, 'apptesters').apps;
  assert.doesNotMatch(apps.find((a) => a.bundleIdentifier === 'com.example.app1').localizedDescription, /Buy now/);
  assert.deepEqual(published(out, 'ipavault'), [], 'an excluded origin is published from nowhere');
  assert.equal(archiveLines(out).length, 3, 'but its line is kept');
  assert.equal(facts(out).get(factsKey(tg)).missingSince !== undefined, true, 'and its record is pruned as before');
});

test('the values the IPA corrected are counted over the archived Entries', async () => {
  const out = temp();
  const wrong = entry(1, { size: 1 });
  const first = await build(out, 0, [wrong, entry(2)], FIRST_TWO);
  const later = await build(out, 1, [entry(2)], FIRST_TWO);
  assert.equal(later.run.corrections.size, first.run.corrections.size);
  assert.equal(later.run.corrections.size, 2);
});

// ---- The seed ------------------------------------------------------------------

test('seed: inspects an archive-only Entry today\'s inputs no longer list, but none of an excluded origin', async () => {
  const stateDir = temp();
  const excluded = 'https://excluded.example/app9.ipa';
  const archive = openArchive(join(stateDir, ENTRY_ARCHIVE_DIR));
  archive.add(entry(2), { input: 'aggregate', position: 0, date: NOW - DAY });
  archive.add(entry(9, { downloadURL: excluded }), { input: 'aggregate', position: 1, date: NOW - DAY });
  const before = storeLines(join(stateDir, ENTRY_ARCHIVE_DIR)).sort();
  const fetch = fakeFetch({ [config.aggregateURL]: () => new Response(JSON.stringify({ name: 'Test', apps: [entry(1)] }), { status: 200 }), ...FIRST_TWO });
  const summary = await runSeed({ config: { ...config, excludedOrigins: ['host:excluded.example'] }, stateDir, fetch, clock: fakeClock(NOW) });
  assert.equal(summary.ok, 2);
  assert.equal(summary.totals.urls, 2);
  const read = new Map(storeLines(join(stateDir, FACTS_DIR)).map((line) => JSON.parse(line)).map((r) => [r.url, r.bundleID]));
  assert.deepEqual([...read.keys()].sort(), [url(1), url(2)]);
  assert.equal(read.get(url(2)), 'com.example.app2');
  assert.deepEqual(storeLines(join(stateDir, ENTRY_ARCHIVE_DIR)).sort(), before, 'the seed only reads the archive');
});

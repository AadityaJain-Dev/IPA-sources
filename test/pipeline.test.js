import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { validateConfig } from '../src/config.js';
import { runBuild, runSeed, mergeFacts, neverAttempted, ipaURLs } from '../src/pipeline.js';
import { seedUpload, seedDownload, SeedUploadError } from '../src/seed-upload.js';
import { openFactsStore, readFacts } from '../src/facts-store.js';
import { storeLines } from './helpers/facts.js';
import { tilePNG } from '../src/icons.js';
import { fakeFetch, fakeClock, makeIpa } from './helpers/fake-host.js';

const fixtureText = readFileSync(new URL('./fixtures/repo.json', import.meta.url), 'utf8');
const fixture = JSON.parse(fixtureText);
const config = validateConfig({
  aggregateURL: 'https://fastsign.dev/repo.json',
  baseURL: 'https://example.github.io/ipa-sources',
  identifierPrefix: 'io.github.example.ipa-sources',
  stripDescriptionPatterns: ['\\s*Get pinged when any of your tweaks update\\. Free on Discord:\\s*https://discord\\.gg/mnJjP5qJRC\\s*$'],
  ipaReads: { maxPerRun: 1000, concurrency: { 'github.com': 6, default: 2 }, delayMs: 0, timeoutMs: 5000, maxTries: 5 },
  ignoredLibraries: ['libsubstrate'],
  makers: ['ipavault'],
});
const sourcesFile = JSON.parse(readFileSync(new URL('../sources.json', import.meta.url), 'utf8'));
const temp = (prefix) => mkdtempSync(join(tmpdir(), prefix));

/** Serves the fixture and an IPA for every Entry, except one that 404s. */
function network() {
  const files = { [config.aggregateURL]: () => new Response(fixtureText, { status: 200 }) };
  for (const entry of fixture.apps) {
    if (entry.name === 'UTM') continue; // 404
    const spotifyNoPlugins = entry.name === 'Spotify' && /2040/.test(entry.downloadURL);
    files[entry.downloadURL] = makeIpa({
      bundleID: entry.bundleIdentifier,
      version: entry.version,
      build: entry.version,
      libraries: entry.bundleIdentifier === 'com.google.ios.youtube' ? [`${entry.name.split(' ')[0].replace(/\W/g, '')}.dylib`] : entry.name === 'Spotify' ? ['EeveeSpotify.dylib'] : [],
      extensions: spotifyNoPlugins ? [] : ['Widget'],
    });
  }
  files['https://github.com/utmapp.png?size=256'] = tilePNG('U', 'avatar');
  return fakeFetch(files);
}

test('build writes the whole publish tree, and a second run keeps every ID', async () => {
  const out = temp('publish-');
  const fetch = network();
  const options = { config, out, sourcesFile, fetch, clock: fakeClock(), now: () => new Date('2026-12-22T03:00:00Z') };
  const first = await runBuild(options);

  const files = readdirSync(join(out, 'site', 'sources')).sort();
  assert.equal(files.length, sourcesFile.sources.length + 2, 'one file per Source, plus UTM\'s Developer Source and unclassified.json');
  assert.ok(files.includes('unclassified.json') && files.includes('ipavault.json') && files.includes('github-utmapp.json'));
  const utm = JSON.parse(readFileSync(join(out, 'site', 'sources', 'github-utmapp.json'), 'utf8'));
  assert.equal(utm.name, 'osy (utmapp)');
  assert.equal(utm.identifier, 'io.github.example.ipa-sources.github-utmapp');
  assert.equal(utm.website, 'https://github.com/utmapp');
  assert.deepEqual(first.index.sources.slice(-2).map((s) => [s.slug, s.kind]), [['github-utmapp', 'developer'], ['unclassified', 'mixed']]);
  assert.match(first.report, /Developer Sources: 1, new this run: osy \(utmapp\)/);
  for (const name of ['site/index.json', 'site/index.html', '_state/ipa-facts', '_state/variants.json']) assert.ok(existsSync(join(out, name)), name);
  for (const name of ['app.js', 'logic.js', 'favicon.svg']) assert.ok(existsSync(join(out, 'site', name)), name);
  const styles = readFileSync(join(out, 'site', 'styles.css'), 'utf8');
  assert.match(styles, /\.pill-green/, 'the stylesheet is compiled');
  assert.doesNotMatch(styles, /@apply|@tailwind|@import|url\(\s*["']?https?:/, 'nothing left to compile or fetch');

  const ipavault = JSON.parse(readFileSync(join(out, 'site', 'sources', 'ipavault.json'), 'utf8'));
  assert.equal(ipavault.identifier, 'io.github.example.ipa-sources.ipavault');
  assert.deepEqual(ipavault.apps.map((a) => a.name).sort(), ['Spotify', 'Spotify (No Plugins)', 'YouTube (YTPlus 6.0.3)']);
  const identifiers = files.map((f) => JSON.parse(readFileSync(join(out, 'site', 'sources', f), 'utf8')).identifier);
  assert.equal(new Set(identifiers).size, identifiers.length, 'unique identifiers');

  assert.equal(first.run.inspection.ok, fixture.apps.length - 1);
  assert.equal(first.run.inspection.failed, 1);
  assert.match(first.report, /HTTP 404/);
  assert.equal(first.index.aggregate.entries, fixture.apps.length);
  for (const name of readdirSync(join(out, '_state/ipa-facts'))) {
    const urls = readFileSync(join(out, '_state/ipa-facts', name), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l).url);
    assert.deepEqual(urls, [...urls].sort(), `facts store is compacted and sorted: ${name}`);
  }
  assert.equal(storeLines(join(out, '_state/ipa-facts')).length, fixture.apps.length);

  const allIDs = () => readdirSync(join(out, 'site', 'sources')).flatMap((f) => JSON.parse(readFileSync(join(out, 'site', 'sources', f), 'utf8')).apps.map((a) => a.bundleIdentifier)).sort();
  const before = allIDs();
  const requestsBefore = fetch.requests.length;
  const second = await runBuild(options);
  assert.deepEqual(allIDs(), before);
  assert.equal(second.run.inspection.total, 0, 'nothing re-read: ok URLs skipped, the 404 waits for its retry day');
  assert.equal(fetch.requests.length - requestsBefore, 1, 'only the Aggregate Repo was fetched');
  assert.equal(second.run.newVariants.length, 0);
  assert.match(second.report, /Developer Sources: 1\n/, 'not new the second time');
});

test('a Developer Source whose Entries left the Aggregate Repo keeps its Source File, empty', async () => {
  const out = temp('publish-');
  const withoutUTM = { ...fixture, apps: fixture.apps.filter((e) => e.name !== 'UTM') };
  mkdirSync(join(out, 'site'), { recursive: true });
  writeFileSync(join(out, 'site', 'index.json'), JSON.stringify({
    aggregate: { entries: withoutUTM.apps.length },
    sources: [{ slug: 'github-utmapp', name: 'osy', kind: 'developer' }],
  }));
  mkdirSync(join(out, '_state'));
  writeFileSync(join(out, '_state', 'variants.json'), JSON.stringify({ version: 1, sources: {} }));
  const fetch = async (url, init) => (url === config.aggregateURL ? new Response(JSON.stringify(withoutUTM), { status: 200 }) : network()(url, init));
  await runBuild({ config, out, sourcesFile, fetch, clock: fakeClock(), budget: 0 });
  const utm = JSON.parse(readFileSync(join(out, 'site', 'sources', 'github-utmapp.json'), 'utf8'));
  assert.equal(utm.name, 'osy');
  assert.deepEqual(utm.apps, []);
});

test('a sudden drop in Entries stops the build before anything is written', async () => {
  const out = temp('publish-');
  writeFileSync(join(out, 'index.json'), JSON.stringify({ aggregate: { entries: 1000 } }));
  await assert.rejects(runBuild({ config, out, sourcesFile, fetch: network(), clock: fakeClock() }), /fewer than half/);
  assert.equal(existsSync(join(out, 'site', 'sources', 'ipavault.json')), false);
});

test('the hosting config in deploy/ is copied to the publish root, next to site/ and _state/', async () => {
  const out = temp('publish-');
  const deployDir = temp('deploy-');
  writeFileSync(join(deployDir, 'wrangler.jsonc'), '{ "assets": { "directory": "./site" } }');
  await runBuild({ config, out, sourcesFile, fetch: network(), clock: fakeClock(), budget: 0, deployDir });
  assert.equal(readFileSync(join(out, 'wrangler.jsonc'), 'utf8'), '{ "assets": { "directory": "./site" } }');
  assert.deepEqual(readdirSync(out).sort(), ['_state', 'site', 'wrangler.jsonc']);
});

test('the real deploy/wrangler.jsonc serves only site/ under the Worker name ipa-sources', () => {
  const text = readFileSync(new URL('../deploy/wrangler.jsonc', import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, '');
  const wrangler = JSON.parse(text);
  assert.equal(wrangler.name, 'ipa-sources');
  assert.equal(wrangler.assets.directory, './site');
  assert.equal(wrangler.main, undefined, 'assets only: no Worker script');
});

test('the site moves into site/: copies an older build left at the publish root are removed', async () => {
  const out = temp('publish-');
  mkdirSync(join(out, 'sources'), { recursive: true });
  writeFileSync(join(out, 'sources', 'old.json'), '{}');
  writeFileSync(join(out, 'index.html'), 'old');
  writeFileSync(join(out, 'index.json'), JSON.stringify({ aggregate: { entries: fixture.apps.length } }));
  await runBuild({ config, out, sourcesFile, fetch: network(), clock: fakeClock(), budget: 0 });
  for (const name of ['index.html', 'index.json', 'sources']) assert.equal(existsSync(join(out, name)), false, name);
  assert.ok(existsSync(join(out, 'site', 'sources', 'ipavault.json')));
});

test('budget 0 publishes everything as unverified', async () => {
  const out = temp('publish-');
  const result = await runBuild({ config, out, sourcesFile, fetch: network(), clock: fakeClock(), budget: 0 });
  assert.equal(result.run.inspection.done, 0);
  const tubevault = JSON.parse(readFileSync(join(out, 'site', 'sources', 'tubevault.json'), 'utf8'));
  assert.ok(tubevault.apps.every((a) => a.localizedDescription.startsWith('⚠ Not yet verified')));
});

test('every Source File gets its own icon: a saved picture, or else a generated tile', async () => {
  const out = temp('publish-');
  const iconsDir = temp('icons-');
  writeFileSync(join(iconsDir, 'ipavault.jpg'), 'saved picture');
  await runBuild({ config, out, sourcesFile, fetch: network(), clock: fakeClock(), budget: 0, iconsDir });
  const read = (slug) => JSON.parse(readFileSync(join(out, 'site', 'sources', `${slug}.json`), 'utf8'));
  assert.equal(read('ipavault').iconURL, `${config.baseURL}/icons/ipavault.jpg`);
  assert.equal(read('ipavault').META.repoIcon, read('ipavault').iconURL);
  assert.equal(readFileSync(join(out, 'site', 'icons', 'ipavault.jpg'), 'utf8'), 'saved picture');
  assert.equal(read('tubevault').iconURL, `${config.baseURL}/icons/tubevault.png`);
  assert.equal(readFileSync(join(out, 'site', 'icons', 'tubevault.png')).subarray(1, 4).toString(), 'PNG');
});

test('excluded origins publish nothing, and a Source File from an earlier build is removed', async () => {
  const out = temp('publish-');
  mkdirSync(join(out, 'site', 'sources'), { recursive: true });
  writeFileSync(join(out, 'site', 'sources', 'fastsign.json'), '{}');
  const excluding = validateConfig({ ...structuredClone(config), excludedOrigins: ['host:fastsign.dev'] });
  await runBuild({ config: excluding, out, sourcesFile, fetch: network(), clock: fakeClock(), budget: 0 });
  assert.equal(existsSync(join(out, 'site', 'sources', 'fastsign.json')), false);
  const unclassified = readFileSync(join(out, 'site', 'sources', 'unclassified.json'), 'utf8');
  assert.ok(!unclassified.includes('dev.fastsign.app'), 'not moved to Unclassified either');
});

test('ipaURLs puts the newest Entries first', () => {
  const urls = ipaURLs(fixture.apps);
  assert.equal(urls.length, new Set(fixture.apps.map((a) => a.downloadURL)).size);
  assert.match(urls.at(-1), /UTM/, 'the 2024 UTM build is last');
});

test('mergeFacts prefers ok records, then the latest attempt', () => {
  const a = new Map([['u1', { url: 'u1', status: 'ok' }], ['u2', { url: 'u2', status: 'failed', lastTriedAt: '2026-01-01' }]]);
  const b = new Map([['u1', { url: 'u1', status: 'failed', lastTriedAt: '2026-12-01' }], ['u2', { url: 'u2', status: 'failed', lastTriedAt: '2026-02-01' }], ['u3', { url: 'u3', status: 'ok' }]]);
  const merged = mergeFacts(a, b);
  assert.equal(merged.get('u1').status, 'ok');
  assert.equal(merged.get('u2').lastTriedAt, '2026-02-01');
  assert.equal(merged.size, 3);
});

test('seed then seed-upload pushes the facts store to a new publish branch, merging on later uploads', async () => {
  const root = temp('seed-');
  const remote = join(root, 'remote.git');
  const repo = join(root, 'repo');
  const env = { GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.invalid', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.invalid' };
  const git = (args, cwd) => execFileSync('git', args, { cwd, env: { ...process.env, ...env }, encoding: 'utf8' }).trim();
  git(['init', '-q', '--bare', remote], root);
  git(['init', '-q', '-b', 'main', repo], root);
  writeFileSync(join(repo, 'README.md'), 'x');
  git(['add', '.'], repo);
  git(['commit', '-q', '-m', 'init'], repo);
  git(['remote', 'add', 'origin', remote], repo);
  git(['push', '-q', 'origin', 'main'], repo);

  const stateDir = join(repo, '.cache', '_state');
  const aggregateFile = join(repo, '.cache', 'repo.json');
  // The seed has no budget: every IPA is attempted (the 404 one is recorded as failed).
  const summary = await runSeed({ config, stateDir, fetch: network(), clock: fakeClock(), saveAggregate: aggregateFile });
  assert.equal(summary.ok, fixture.apps.length - 1);
  assert.equal(summary.totals.ok, fixture.apps.length - 1);
  assert.equal(summary.totals.neverTried, 0);
  assert.equal(summary.totals.problems.length, 1);
  assert.ok(existsSync(join(stateDir, 'hosts.json')));
  assert.equal(neverAttempted(fixture.apps, readFacts(join(stateDir, 'ipa-facts'))).length, 0);

  const first = seedUpload({ repoDir: repo, stateDir, aggregateFile, env });
  assert.equal(first.pushed, true);
  const publishedFiles = git(['ls-tree', '--name-only', 'origin/publish:_state/ipa-facts'], repo).split('\n');
  assert.equal(publishedFiles.length, 16);
  const published = publishedFiles.flatMap((name) => git(['show', `origin/publish:_state/ipa-facts/${name}`], repo).split('\n').filter(Boolean));
  assert.equal(published.length, fixture.apps.length);
  assert.equal(git(['ls-tree', '--name-only', 'origin/publish'], repo), '_state', 'the publish branch holds only _state');
  assert.equal(git(['ls-tree', '--name-only', 'origin/publish:_state'], repo), 'ipa-facts', 'hosts.json stays local');
  assert.equal(git(['branch', '--list', 'publish*'], repo), '', 'no leftover local branch');
  assert.equal(seedUpload({ repoDir: repo, stateDir, aggregateFile, env }).pushed, false, 'nothing new to push');

  // Another computer: a fresh clone gets the uploaded facts and keeps its own newer ones.
  const clone = join(root, 'clone');
  git(['clone', '-q', remote, clone], root);
  const cloneState = join(clone, '.cache', '_state');
  assert.deepEqual(seedDownload({ repoDir: clone, stateDir: cloneState, env }), { downloaded: fixture.apps.length, records: fixture.apps.length });
  assert.equal(readFacts(join(cloneState, 'ipa-facts')).size, fixture.apps.length);
  rmSync(join(cloneState, 'ipa-facts'), { recursive: true });
  writeFileSync(join(cloneState, 'ipa-facts.jsonl'), `${JSON.stringify({ url: 'https://example.com/new.ipa', status: 'ok' })}\n`);
  assert.equal(seedDownload({ repoDir: clone, stateDir: cloneState, env }).records, fixture.apps.length + 1);
  assert.equal(seedDownload({ repoDir: clone, stateDir: cloneState, env, branch: 'missing' }).downloaded, 0);

  // An old single file, not yet moved into the folder, is not uploaded.
  rmSync(join(stateDir, 'ipa-facts'), { recursive: true });
  writeFileSync(join(stateDir, 'ipa-facts.jsonl'), `${JSON.stringify({ url: fixture.apps[0].downloadURL, status: 'ok' })}\n`);
  assert.throws(() => seedUpload({ repoDir: repo, stateDir, aggregateFile, env }), /Run "npm run seed" once first/);
  assert.ok(existsSync(join(stateDir, 'ipa-facts.jsonl')), 'and is left as it is');
  rmSync(join(stateDir, 'ipa-facts.jsonl'));
  assert.throws(() => seedUpload({ repoDir: repo, stateDir, aggregateFile, env }), SeedUploadError);
  openFactsStore(join(stateDir, 'ipa-facts')).append({ url: fixture.apps[0].downloadURL, status: 'ok' });
  assert.throws(() => seedUpload({ repoDir: repo, stateDir, aggregateFile, env }), /never attempted/);
});

test('seed: a host that never answers is saved as unreachable, skipped next time, and --recheck-hosts tries it again', async () => {
  const stateDir = temp('seed-hosts-');
  const files = network();
  const fetch = async (url, init) => (new URL(url).hostname === 'github.com' ? Promise.reject(new TypeError('fetch failed', { cause: { code: 'UND_ERR_CONNECT_TIMEOUT' } })) : files(url, init));
  const ghCount = ipaURLs(fixture.apps).filter((u) => new URL(u).hostname === 'github.com').length;
  assert.ok(ghCount > 0);
  const first = await runSeed({ config, stateDir, fetch, clock: fakeClock() });
  assert.deepEqual(first.unreachableHosts.map((h) => [h.host, h.notRead]), [['github.com', ghCount]]);
  assert.equal(first.totals.neverTried, ghCount);
  assert.ok(JSON.parse(readFileSync(join(stateDir, 'hosts.json'), 'utf8')).unreachable['github.com']);

  const second = await runSeed({ config, stateDir, fetch, clock: fakeClock() });
  assert.equal(second.total, 0);
  const third = await runSeed({ config, stateDir, fetch: files, clock: fakeClock(), recheckHosts: true });
  assert.equal(third.done, ghCount, 'every github.com URL is read again (UTM is a 404 in the fixture)');
  assert.deepEqual(JSON.parse(readFileSync(join(stateDir, 'hosts.json'), 'utf8')).unreachable, {});
});

test('index.json gives every Source its Trust Level and published icon; unused trust entries are reported', async () => {
  const out = temp('publish-');
  const iconsDir = temp('icons-');
  writeFileSync(join(iconsDir, 'ipavault.jpg'), 'saved picture');
  const trustFile = { ipavault: { level: 'verified', reason: 'Official' }, tubevault: { level: 'caution', reason: 'Bundles ads' }, 'gone-source': { level: 'trusted' } };
  const { index, report } = await runBuild({ config, out, sourcesFile, trustFile, fetch: network(), clock: fakeClock(), budget: 0, iconsDir });
  const written = JSON.parse(readFileSync(join(out, 'site', 'index.json'), 'utf8'));
  assert.deepEqual(written, index);
  const fields = (slug) => {
    const { trust, trustReason, cautionReason, icon } = written.sources.find((s) => s.slug === slug);
    return { trust, trustReason, cautionReason, icon };
  };
  assert.deepEqual(fields('ipavault'), { trust: 'verified', trustReason: 'Official', cautionReason: null, icon: 'icons/ipavault.jpg' });
  assert.deepEqual(fields('tubevault'), { trust: 'caution', trustReason: 'Bundles ads', cautionReason: 'Bundles ads', icon: 'icons/tubevault.png' });
  assert.equal(fields('unclassified').trust, 'standard');
  assert.equal(fields('github-utmapp').trust, 'standard');
  assert.ok(existsSync(join(out, 'site', fields('unclassified').icon)));
  assert.match(report, /- gone-source/);
});

test('a bad trust.json stops the build before anything is written', async () => {
  const out = temp('publish-');
  await assert.rejects(runBuild({ config, out, sourcesFile, trustFile: { ipavault: { level: 'great' } }, fetch: network(), clock: fakeClock() }), /great/);
  assert.equal(existsSync(join(out, 'site', 'sources')), false);
});

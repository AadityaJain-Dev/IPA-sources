// What Source Files and the site do with the icons the app icons pass stored: `iconURL` as a fallback, and site/app-icons/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { validateConfig } from '../src/config.js';
import { loadSources } from '../src/sources.js';
import { emptyRegistry, groupVariants } from '../src/variants.js';
import { buildSourceFile, validateApp } from '../src/source-file.js';
import { runBuild } from '../src/pipeline.js';
import { appIconsPass, openAppIcons } from '../src/icon-pass.js';
import { writePassStore } from '../src/pass-store.js';
import { tilePNG } from '../src/icons.js';
import { fakeFetch, fakeClock, makeIpa } from './helpers/fake-host.js';
import { buildZip } from './helpers/zip-builder.js';
import { encodeBplist } from './helpers/bplist-builder.js';
import { standardPNG } from './helpers/png-builder.js';

const fixtureText = readFileSync(new URL('./fixtures/repo.json', import.meta.url), 'utf8');
const fixture = JSON.parse(fixtureText);
const sourcesFile = JSON.parse(readFileSync(new URL('../sources.json', import.meta.url), 'utf8'));
const config = validateConfig({
  aggregateURL: 'https://fastsign.dev/repo.json',
  baseURL: 'https://example.github.io/ipa-sources',
  identifierPrefix: 'io.github.example.ipa-sources',
  ipaReads: { maxPerRun: 1000, concurrency: { default: 2 }, delayMs: 0, timeoutMs: 5000, maxTries: 3 },
});
const temp = () => mkdtempSync(join(tmpdir(), 'app-icons-'));

// ---- One Source File ---------------------------------------------------------

const source = loadSources({ sources: [{ slug: 'kamohacks', name: '@kamohacks', kind: 'telegram', match: [{ telegram: 'kamohacks' }] }] }).bySlug.get('kamohacks');
const entry = (bundleID, extra = {}) => ({ name: bundleID, bundleIdentifier: bundleID, version: '1.0', versionDate: '2026-12-10', downloadURL: `https://files.example.com/${bundleID}.ipa`, developerName: 'Dev', ...extra });
const OURS = 'https://example.github.io/ipa-sources/app-icons/';

function buildFile(entries, stored = []) {
  const grouped = groupVariants('kamohacks', entries, { facts: new Map(), registry: emptyRegistry(), config });
  const appIcon = (bundleID) => (stored.includes(bundleID) ? `${OURS}${bundleID}.png` : null);
  return buildSourceFile(source, grouped, { config, facts: new Map(), appIcon });
}
const appOf = (result, id) => result.file.apps.find((app) => app.bundleIdentifier === id);

test('our icon is used only when the Entry gives none, and a Source\'s own is never replaced', () => {
  const entries = [
    entry('a.none'),
    entry('b.own', { iconURL: 'https://source.example/b.png' }),
    entry('c.esign', { icon: 'https://source.example/c.png' }),
    entry('d.broken', { iconURL: 'not a URL' }),
    entry('e.half', { iconURL: '', icon: 'https://source.example/e.png' }),
  ];
  const result = buildFile(entries, entries.map((e) => e.bundleIdentifier));
  assert.equal(appOf(result, 'a.none').iconURL, `${OURS}a.none.png`);
  assert.equal(appOf(result, 'a.none').icon, `${OURS}a.none.png`);
  assert.equal(appOf(result, 'b.own').iconURL, 'https://source.example/b.png');
  assert.equal(appOf(result, 'c.esign').iconURL, 'https://source.example/c.png');
  assert.equal(appOf(result, 'd.broken').iconURL, `${OURS}d.broken.png`, 'an address no Store can load is no icon');
  assert.equal(appOf(result, 'e.half').iconURL, 'https://source.example/e.png');
  assert.deepEqual(result.ownIcons.sort(), ['a.none', 'd.broken']);
});

test('an app dropped for having no icon is now kept and counted, and passes validation; without an icon it is still dropped', () => {
  const entries = [entry('a.none'), entry('b.none')];
  const before = buildFile(entries);
  assert.equal(before.file.apps.length, 0);
  assert.equal(before.dropped.length, 2);
  assert.deepEqual(before.ownIcons, []);

  const after = buildFile(entries, ['a.none']);
  assert.deepEqual(after.file.apps.map((app) => app.bundleIdentifier), ['a.none']);
  assert.deepEqual(validateApp(appOf(after, 'a.none')), []);
  assert.deepEqual(after.ownIcons, ['a.none']);
  assert.deepEqual(after.dropped.map((d) => [d.id, d.problems]), [['b.none', ['iconURL is not a valid URL']]]);
});

test('an app left out for another reason does not count as published with our icon', () => {
  const result = buildFile([entry('a.none', { developerName: '', name: '' })], ['a.none']);
  assert.equal(result.file.apps.length, 0);
  assert.deepEqual(result.ownIcons, []);
});

// ---- The stored icons --------------------------------------------------------

const png = standardPNG([[1, 2, 3, 255]]);

/** A state folder whose store has `records` (key → fields) and whose folder has `files` (name → bytes). */
function stored(records, files, stateDir = temp()) {
  writePassStore(join(stateDir, 'app-icons.json'), new Map(Object.entries(records).map(([key, fields]) => [key, { key, status: 'ok', checkedAt: '2026-12-20T00:00:00.000Z', ...fields }])));
  mkdirSync(join(stateDir, 'app-icons'), { recursive: true });
  for (const [name, data] of Object.entries(files)) writeFileSync(join(stateDir, 'app-icons', name), data);
  return stateDir;
}

test('only the icons used are copied to site/app-icons/, and old copies go', () => {
  const stateDir = stored({ 'a.one': { file: 'a.one.png' }, 'b.two': { file: 'b.two.png' } }, { 'a.one.png': png, 'b.two.png': png });
  const site = temp();
  mkdirSync(join(site, 'app-icons'));
  writeFileSync(join(site, 'app-icons', 'gone.png'), png);
  const icons = openAppIcons({ stateDir, site, baseURL: config.baseURL });
  assert.equal(icons.urlFor('a.one'), `${config.baseURL}/app-icons/a.one.png`);
  assert.equal(icons.urlFor('b.two'), `${config.baseURL}/app-icons/b.two.png`);
  icons.publish(['a.one', 'a.one']);
  assert.deepEqual(readdirSync(join(site, 'app-icons')), ['a.one.png']);
  assert.deepEqual(readFileSync(join(site, 'app-icons', 'a.one.png')), png);
});

test('a record without a usable file gives no icon', () => {
  const stateDir = stored(
    { 'a.none': { file: null }, 'b.lost': { file: 'b.lost.png' }, 'c.odd': { file: '../secret' }, 'd.failed': { status: 'failed' } },
    { 'a.none.png': png, 'c.odd.png': png },
  );
  writeFileSync(join(stateDir, 'secret'), 'x');
  const icons = openAppIcons({ stateDir, site: temp(), baseURL: config.baseURL });
  for (const id of ['a.none', 'b.lost', 'c.odd', 'd.failed', 'e.unknown', '__proto__']) assert.equal(icons.urlFor(id), null, id);
});

// ---- A whole build -----------------------------------------------------------

/** A fixture IPA; with `icon`, one whose Info.plist names it. */
function ipaFor(e, icon) {
  if (!icon) return makeIpa({ bundleID: e.bundleIdentifier, version: e.version, build: e.version });
  const plist = { CFBundleIdentifier: e.bundleIdentifier, CFBundleShortVersionString: e.version, CFBundleVersion: e.version, CFBundleIcons: { CFBundlePrimaryIcon: { CFBundleIconFiles: ['AppIcon60x60'] } } };
  return buildZip([
    { name: 'Payload/App.app/Info.plist', data: encodeBplist(plist) },
    { name: 'Payload/App.app/AppIcon60x60@2x.png', data: icon, method: 0 },
  ]);
}

/** The fixture's Aggregate Repo and its IPAs; those of `withIcon` (bundle IDs) hold an icon. */
function network(withIcon = []) {
  const files = { [config.aggregateURL]: () => new Response(fixtureText, { status: 200 }) };
  for (const e of fixture.apps) files[e.downloadURL] = ipaFor(e, withIcon.includes(e.bundleIdentifier) ? png : null);
  files['https://github.com/utmapp.png?size=256'] = tilePNG('U', 'avatar');
  return fakeFetch(files);
}

const build = (out, options = {}) => runBuild({ config, out, sourcesFile, clock: fakeClock(), now: () => new Date('2026-12-22T03:00:00Z'), fetch: network(), ...options });
const sourceFile = (out, slug) => JSON.parse(readFileSync(join(out, 'site', 'sources', `${slug}.json`), 'utf8'));

/** Every file under `dir`, path → contents. */
function tree(dir, prefix = '') {
  const files = {};
  for (const name of readdirSync(dir).sort()) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) Object.assign(files, tree(path, `${prefix}${name}/`));
    else files[`${prefix}${name}`] = readFileSync(path);
  }
  return files;
}

test('a build reads the icon from the IPA, publishes it and the app that was left out, and reports the count', async () => {
  const out = temp();
  const result = await build(out, { fetch: network(['com.example.broken', 'com.spotify.client']) });
  const broken = sourceFile(out, 'kamohacks').apps.find((app) => app.bundleIdentifier === 'com.example.broken');
  assert.equal(broken.iconURL, `${config.baseURL}/app-icons/com.example.broken.png`);
  assert.deepEqual(readdirSync(join(out, 'site', 'app-icons')), ['com.example.broken.png'], 'Spotify has its Source\'s icon');
  assert.deepEqual(readFileSync(join(out, 'site', 'app-icons', 'com.example.broken.png')), png);
  assert.ok(existsSync(join(out, '_state', 'app-icons', 'com.spotify.client.png')), 'but the store has it');
  assert.equal(result.run.ownIcons, 1);
  assert.match(result.report, /Apps published with our icon: 1\n/);
});

test('with no icon stored, the build writes byte for byte what it writes without the pass', async () => {
  const without = temp();
  const plain = await build(without, { passes: [] });

  const withPass = temp();
  const ran = await build(withPass, { passes: [appIconsPass] });

  // A store that knows of the Apps but holds no icon.
  const noIcons = temp();
  stored({ 'com.example.broken': { file: null, iconFiles: [] }, 'com.spotify.client': { file: null, iconFiles: [] } }, {}, join(noIcons, '_state'));
  await build(noIcons, { passes: [appIconsPass] });

  const site = tree(join(without, 'site'));
  assert.deepEqual(tree(join(withPass, 'site')), site);
  assert.deepEqual(tree(join(noIcons, 'site')), site);
  assert.ok(!existsSync(join(without, 'site', 'app-icons')));
  for (const report of [plain.report, ran.report]) assert.ok(!report.includes('our icon'));
});

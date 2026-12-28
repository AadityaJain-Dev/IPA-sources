// What Source Files and the site do with the icons the app icons pass stored: `iconURL` as a fallback, and site/app-icons/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { crc32 } from 'node:zlib';
import { validateConfig } from '../../src/config.js';
import { loadSources } from '../../src/sources.js';
import { emptyRegistry, groupVariants } from '../../src/variants.js';
import { buildSourceFile, validateApp } from '../../src/source-file.js';
import { runBuild } from '../../src/pipeline.js';
import { appIconsPass, openAppIcons } from '../../src/icon-pass.js';
import { readPassStore, writePassStore } from '../../src/pass-store.js';
import { tilePNG } from '../../src/icons.js';
import { fakeFetch, fakeClock, makeIpa } from '../helpers/fake-host.js';
import { buildZip } from '../helpers/zip-builder.js';
import { encodeBplist } from '../helpers/bplist-builder.js';
import { standardPNG } from '../helpers/png-builder.js';

const fixtureText = readFileSync(new URL('../fixtures/repo.json', import.meta.url), 'utf8');
const fixture = JSON.parse(fixtureText);
const sourcesFile = JSON.parse(readFileSync(new URL('../../sources.json', import.meta.url), 'utf8'));
const config = validateConfig({
  aggregateURL: 'https://fastsign.dev/repo.json',
  baseURL: 'https://example.github.io/ipa-sources',
  identifierPrefix: 'io.github.example.ipa-sources',
  ipaReads: { maxPerRun: 1000, concurrency: { default: 2 }, delayMs: 0, timeoutMs: 5000, maxTries: 3 },
});
const temp = () => mkdtempSync(join(tmpdir(), 'app-icons-'));
/** What the stored file of a picture is called. */
const nameOf = (data) => `${crc32(data)}-${data.length}.png`;

// ---- One Source File ---------------------------------------------------------

const source = loadSources({ sources: [{ slug: 'kamohacks', name: '@kamohacks', kind: 'telegram', match: [{ telegram: 'kamohacks' }] }] }).bySlug.get('kamohacks');
const entry = (bundleID, extra = {}) => ({ name: bundleID, bundleIdentifier: bundleID, version: '1.0', versionDate: '2026-12-10', downloadURL: `https://files.example.com/${bundleID}.ipa`, developerName: 'Dev', ...extra });
const OURS = 'https://example.github.io/ipa-sources/app-icons/';
/** The IPA facts that verify an Entry's build. */
const read = (e, libraries = []) => [e.downloadURL, { status: 'ok', bundleID: e.bundleIdentifier, version: e.version, buildVersion: e.version, libraries, extensions: [] }];

/** `stored` lists the `<bundle ID>|<Fingerprint key>` that have an icon; every Entry is verified unless `facts` says otherwise. */
function buildFile(entries, stored = [], { facts = new Map(entries.map((e) => read(e))), asked = [] } = {}) {
  const grouped = groupVariants('kamohacks', entries, { facts, registry: emptyRegistry(), config });
  const appIcon = (bundleID, fingerprint) => {
    asked.push(`${bundleID}|${fingerprint}`);
    return stored.includes(`${bundleID}|${fingerprint}`) ? `${OURS}${bundleID}.png` : null;
  };
  return buildSourceFile(source, grouped, { config, facts, appIcon });
}
const appOf = (result, id) => result.file.apps.find((app) => app.bundleIdentifier === id);
const plain = (id) => `${id}|none|noext`;

test('our icon is used only when the Entry gives none, and a Source\'s own is never replaced', () => {
  const entries = [
    entry('a.none'),
    entry('b.own', { iconURL: 'https://source.example/b.png' }),
    entry('c.esign', { icon: 'https://source.example/c.png' }),
    entry('d.broken', { iconURL: 'not a URL' }),
    entry('e.half', { iconURL: '', icon: 'https://source.example/e.png' }),
  ];
  const result = buildFile(entries, entries.map((e) => plain(e.bundleIdentifier)));
  assert.equal(appOf(result, 'a.none').iconURL, `${OURS}a.none.png`);
  assert.equal(appOf(result, 'a.none').icon, `${OURS}a.none.png`);
  assert.equal(appOf(result, 'b.own').iconURL, 'https://source.example/b.png');
  assert.equal(appOf(result, 'c.esign').iconURL, 'https://source.example/c.png');
  assert.equal(appOf(result, 'd.broken').iconURL, `${OURS}d.broken.png`, 'an address no Store can load is no icon');
  assert.equal(appOf(result, 'e.half').iconURL, 'https://source.example/e.png');
  assert.deepEqual(result.ownIcons.sort(), [['a.none', 'none|noext'], ['d.broken', 'none|noext']]);
});

test('an app dropped for having no icon is now kept and counted, and passes validation; without an icon it is still dropped', () => {
  const entries = [entry('a.none'), entry('b.none')];
  const before = buildFile(entries);
  assert.equal(before.file.apps.length, 0);
  assert.equal(before.dropped.length, 2);
  assert.deepEqual(before.ownIcons, []);

  const after = buildFile(entries, [plain('a.none')]);
  assert.deepEqual(after.file.apps.map((app) => app.bundleIdentifier), ['a.none']);
  assert.deepEqual(validateApp(appOf(after, 'a.none')), []);
  assert.deepEqual(after.ownIcons, [['a.none', 'none|noext']]);
  assert.deepEqual(after.dropped.map((d) => [d.id, d.problems]), [['b.none', ['iconURL is not a valid URL']]]);
});

test('an app left out for another reason does not count as published with our icon', () => {
  const result = buildFile([entry('a.none', { developerName: '', name: '' })], [plain('a.none')]);
  assert.equal(result.file.apps.length, 0);
  assert.deepEqual(result.ownIcons, []);
});

test('the icon is asked for by the Fingerprint of the Variant\'s newest verified build', () => {
  const entries = [
    entry('a.app', { version: '2.0', versionDate: '2026-12-12', downloadURL: 'https://files.example.com/new.ipa' }),
    entry('a.app', { downloadURL: 'https://files.example.com/old.ipa' }),
  ];
  // One Variant holding two Fingerprints, as a merge override makes.
  const facts = new Map([read(entries[0], ['Theta.dylib']), read(entries[1], ['Regram.dylib'])]);
  const overrides = [{ kind: 'merge', source: 'kamohacks', bundleID: 'a.app', fingerprints: ['regram|noext', 'theta|noext'] }];
  const grouped = groupVariants('kamohacks', entries, { facts, registry: emptyRegistry(), config, overrides });
  const asked = [];
  buildSourceFile(source, grouped, { config, facts, appIcon: (...pair) => (asked.push(pair), null) });
  assert.deepEqual(asked, [['a.app', 'theta|noext']]);
});

test('a Variant without a verified build gets no stored icon', () => {
  const asked = [];
  const entries = [entry('a.unread'), entry('b.unread', { iconURL: 'https://source.example/b.png' })];
  const result = buildFile(entries, entries.map((e) => plain(e.bundleIdentifier)), { facts: new Map(), asked });
  assert.deepEqual(asked, []);
  assert.deepEqual(result.ownIcons, []);
  assert.deepEqual(result.file.apps.map((app) => app.bundleIdentifier), ['b.unread']);
  assert.deepEqual(result.dropped.map((d) => [d.id, d.problems]), [['a.unread', ['iconURL is not a valid URL']]]);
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

test('only the icons used are copied to site/app-icons/, each once, and old copies go', () => {
  const stateDir = stored(
    { 'a.one|none|noext': { file: '1-68.png' }, 'b.two|theta|ext': { file: '2-68.png' }, 'c.same|none|noext': { file: '1-68.png' } },
    { '1-68.png': png, '2-68.png': png },
  );
  const site = temp();
  mkdirSync(join(site, 'app-icons'));
  writeFileSync(join(site, 'app-icons', 'gone.png'), png);
  const icons = openAppIcons({ stateDir, site, baseURL: config.baseURL });
  assert.equal(icons.urlFor('a.one', 'none|noext'), `${config.baseURL}/app-icons/1-68.png`);
  assert.equal(icons.urlFor('b.two', 'theta|ext'), `${config.baseURL}/app-icons/2-68.png`);
  assert.equal(icons.urlFor('b.two', 'none|noext'), null, 'another tweak of the same app');
  icons.publish([['a.one', 'none|noext'], ['c.same', 'none|noext']]);
  assert.deepEqual(readdirSync(join(site, 'app-icons')), ['1-68.png']);
  assert.deepEqual(readFileSync(join(site, 'app-icons', '1-68.png')), png);
});

test('a record without a usable file gives no icon', () => {
  const key = (id) => `${id}|none|noext`;
  const stateDir = stored(
    { [key('a.none')]: { file: null }, [key('b.lost')]: { file: '3-68.png' }, [key('c.odd')]: { file: '../secret' }, [key('d.failed')]: { status: 'failed' }, [key('e.old')]: { file: 'e.old.png' }, 'f.old': { file: '4-68.png' } },
    { 'e.old.png': png, '4-68.png': png },
  );
  writeFileSync(join(stateDir, 'secret'), 'x');
  const icons = openAppIcons({ stateDir, site: temp(), baseURL: config.baseURL });
  for (const id of ['a.none', 'b.lost', 'c.odd', 'd.failed', 'e.old', 'f.old', 'g.unknown', '__proto__']) assert.equal(icons.urlFor(id, 'none|noext'), null, id);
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
  assert.equal(broken.iconURL, `${config.baseURL}/app-icons/${nameOf(png)}`);
  assert.deepEqual(readdirSync(join(out, 'site', 'app-icons')), [nameOf(png)], 'Spotify has its Source\'s icon');
  assert.deepEqual(readFileSync(join(out, 'site', 'app-icons', nameOf(png))), png);
  assert.ok(readPassStore(join(out, '_state', 'app-icons.json')).has('com.spotify.client|none|noext'), 'but the store has it');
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
  stored({ 'com.example.broken|none|noext': { file: null, iconFiles: [] }, 'com.spotify.client|none|noext': { file: null, iconFiles: [] } }, {}, join(noIcons, '_state'));
  await build(noIcons, { passes: [appIconsPass] });

  const site = tree(join(without, 'site'));
  assert.deepEqual(tree(join(withPass, 'site')), site);
  assert.deepEqual(tree(join(noIcons, 'site')), site);
  assert.ok(!existsSync(join(without, 'site', 'app-icons')));
  for (const report of [plain.report, ran.report]) assert.ok(!report.includes('our icon'));
});

// ---- One bundle ID, several tweaks -------------------------------------------

const TWO = { sources: ['a', 'b'].map((slug) => ({ slug, name: `@${slug}`, kind: 'telegram', match: [{ telegram: slug }] })) };
const tweaked = (slug, tweak) => ({ name: `Instagram ${tweak}`, bundleIdentifier: 'com.burbn.instagram', version: '1.0', versionDate: '2026-12-10', downloadURL: `https://fastsign.dev/d/token/${slug}/${tweak}.ipa`, developerName: 'Dev' });
const red = standardPNG([[255, 0, 0, 255]]);
const blue = standardPNG([[0, 0, 255, 255]]);

/** An IPA of Instagram with one tweak library and, with `icon`, that picture. */
const instagram = (library, icon) =>
  buildZip([
    { name: 'Payload/App.app/Info.plist', data: encodeBplist({ CFBundleIdentifier: 'com.burbn.instagram', CFBundleShortVersionString: '1.0', CFBundleVersion: '1.0', CFBundleIcons: { CFBundlePrimaryIcon: { CFBundleIconFiles: ['AppIcon60x60'] } } }) },
    { name: `Payload/App.app/Frameworks/${library}`, data: 'lib', method: 0 },
    { name: 'Payload/App.app/AppIcon60x60@2x.png', data: icon, method: 0 },
  ]);

/** A build of the two Sources `a` and `b`; `builds` is [[Entry, IPA or null for a dead link]]. */
async function buildTwo(out, builds, options = {}) {
  const aggregate = JSON.stringify({ apps: builds.map(([e]) => e) });
  const files = { [config.aggregateURL]: () => new Response(aggregate, { status: 200 }) };
  for (const [e, data] of builds) if (data) files[e.downloadURL] = data;
  return runBuild({ config, out, sourcesFile: TWO, fetch: fakeFetch(files), clock: fakeClock(), now: () => new Date('2026-12-22T03:00:00Z'), ...options });
}
const stateRecords = (out) => readPassStore(join(out, '_state', 'app-icons.json'));
const storedFiles = (out) => readdirSync(join(out, '_state', 'app-icons')).sort();

test('two tweaks of one app get an icon each, and each Source File shows its own', async () => {
  const out = temp();
  await buildTwo(out, [[tweaked('a', 'RyukGram'), instagram('RyukGram.dylib', red)], [tweaked('b', 'Theta'), instagram('Theta.dylib', blue)]]);
  assert.deepEqual([...stateRecords(out).keys()].sort(), ['com.burbn.instagram|ryukgram|noext', 'com.burbn.instagram|theta|noext']);
  assert.deepEqual(storedFiles(out), [nameOf(red), nameOf(blue)].sort());
  assert.equal(sourceFile(out, 'a').apps[0].iconURL, `${config.baseURL}/app-icons/${nameOf(red)}`);
  assert.equal(sourceFile(out, 'b').apps[0].iconURL, `${config.baseURL}/app-icons/${nameOf(blue)}`);
});

test('the same tweak in two Sources shares one record and one file', async () => {
  const out = temp();
  await buildTwo(out, [[tweaked('a', 'Theta'), instagram('Theta.dylib', red)], [tweaked('b', 'Theta'), instagram('Theta.dylib', red)]]);
  assert.deepEqual([...stateRecords(out).keys()], ['com.burbn.instagram|theta|noext']);
  assert.deepEqual(storedFiles(out), [nameOf(red)]);
  for (const slug of ['a', 'b']) assert.equal(sourceFile(out, slug).apps[0].iconURL, `${config.baseURL}/app-icons/${nameOf(red)}`);
  assert.deepEqual(readdirSync(join(out, 'site', 'app-icons')), [nameOf(red)]);
});

test('a build drops the old records and files, and reads the new keys within the pass budget', async () => {
  const out = temp();
  stored({ 'com.burbn.instagram': { file: 'com.burbn.instagram.png', iconFiles: ['AppIcon60x60'] } }, { 'com.burbn.instagram.png': png, 'left-over.png': png }, join(out, '_state'));
  const builds = [[tweaked('a', 'RyukGram'), instagram('RyukGram.dylib', red)], [tweaked('b', 'Theta'), instagram('Theta.dylib', blue)]];
  const oneAtATime = { config: { ...config, passes: { ...config.passes, appIcons: { maxPerRun: 1 } } } };

  await buildTwo(out, builds, oneAtATime);
  assert.equal(stateRecords(out).size, 1);
  assert.ok(![...stateRecords(out).keys()].includes('com.burbn.instagram'));
  assert.equal(storedFiles(out).length, 1);
  assert.match(storedFiles(out)[0], /^\d+-\d+\.png$/);

  await buildTwo(out, builds, oneAtATime);
  assert.equal(stateRecords(out).size, 2);
  assert.deepEqual(storedFiles(out), [nameOf(red), nameOf(blue)].sort());
});

test('a stored icon\'s tint is given only when it is six hex digits', () => {
  const key = (id) => `${id}|none|noext`;
  const stateDir = stored({ [key('a.red')]: { file: '1-68.png', tint: 'dc141e' }, [key('b.odd')]: { file: '1-68.png', tint: 'red' }, [key('c.none')]: { file: '1-68.png', tint: null }, [key('d.old')]: { file: '1-68.png' } }, { '1-68.png': png });
  const icons = openAppIcons({ stateDir, site: temp(), baseURL: config.baseURL });
  assert.equal(icons.tintFor('a.red', 'none|noext'), 'dc141e');
  for (const id of ['b.odd', 'c.none', 'd.old', 'e.unknown']) assert.equal(icons.tintFor(id, 'none|noext'), null, id);
});

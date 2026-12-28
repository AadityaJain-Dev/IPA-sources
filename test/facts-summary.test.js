// The Facts Summary over a version 2 record (spec "Facts Summary"): the main tweaks and their versions, which the
// tweak files pass gives, the bundle ID and the App IDs. What the other passes read is kept but not shown.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { crc32 } from 'node:zlib';
import { validateConfig } from '../src/config.js';
import { loadSources } from '../src/sources.js';
import { emptyRegistry, groupVariants } from '../src/variants.js';
import { buildSourceFile, factsSummary, validateApp } from '../src/source-file.js';
import { runBuild, PASSES } from '../src/pipeline.js';
import { fakeFetch, fakeClock } from './helpers/fake-host.js';
import { buildZip } from './helpers/zip-builder.js';
import { encodeBplist } from './helpers/bplist-builder.js';
import { buildMachO, dylib, LC } from './helpers/macho-builder.js';

const HOST = 'example.github.io';
const BUNDLE_ID = '• Bundle ID: a.b';
const FOOTER = `✔ Verified from the IPA · ${HOST}`;
const IOS = '• iOS 15.0 or later · iPhone, iPad';
const IGNORED = ['libsubstrate', 'zxpluginsinject'];

/** A dylib in Frameworks/, as a record lists it among its Tweak Files. */
const file = (name, checksum) => ({ path: `Frameworks/${name}`, crc32: checksum, size: 1000 });
const loading = (...names) => names.map((name) => `@executable_path/Frameworks/${name}`);

/**
 * A version 2 record. `dylibs` is `{ name: crc32 }`: the injected libraries. `main` names those the app loads; by
 * default it loads them all.
 */
function record(dylibs = {}, { main = Object.keys(dylibs), tweakFiles = [], ...extra } = {}) {
  return {
    factsVersion: 2,
    status: 'ok',
    size: 128_000_000,
    bundleID: 'a.b',
    version: '19.20.2',
    buildVersion: '1',
    minOSVersion: '15.0',
    deviceFamilies: ['iphone', 'ipad'],
    extensions: [],
    libraries: Object.keys(dylibs).sort(),
    tweakFiles: [...Object.entries(dylibs).map(([name, checksum]) => file(name, checksum)), ...tweakFiles],
    main: main === null ? { unread: 'the file is not Mach-O' } : { loads: loading(...main), encrypted: false, minOS: '15.0' },
    ...extra,
  };
}

/** The pass stores: tweak records by the dylib's crc32, settings features by key, extension records by name. */
function stores({ tweaks = {}, settings = {}, extensions = {} } = {}) {
  const map = (object, record) => new Map(Object.entries(object).map(([key, value]) => [key, { key, status: 'ok', ...record(value) }]));
  return {
    tweakFiles: new Map(Object.entries(tweaks).map(([checksum, value]) => [`${checksum}:1000`, { status: 'ok', installName: null, loads: [], strings: [], ...value }])),
    settingsBundles: map(settings, (features) => ({ features })),
    extensionTypes: map(Object.fromEntries(Object.entries(extensions).map(([name, point]) => [`a.b/${name}`, point])), (extensionPoint) => ({ extensionPoint, label: 'Other' })),
  };
}

const summary = (facts, { passStores = stores(), ...options } = {}) =>
  factsSummary({ facts, entry: {}, url: 'https://d/new.ipa' }, { host: HOST, ignoredLibraries: IGNORED, passStores, ...options });
const lines = (...expected) => expected.join('\n');
const tweaksLine = (facts, passStores) => summary(facts, { passStores }).split('\n').find((line) => line.startsWith('• Tweaks:'));
const lineOf = (text, start) => text.split('\n').find((line) => line.startsWith(start));

// ---- The whole summary ---------------------------------------------------------

const FULL = record({ 'YTLite.dylib': 1, 'libcolor.dylib': 2 }, {
  main: ['YTLite.dylib'],
  extensions: ['Share', 'Widgets'],
  tweakFiles: [{ path: 'YTLite.bundle/Root.plist', crc32: 7, size: 70 }],
});
const FULL_STORES = stores({
  tweaks: { 1: { loads: loading('libcolor.dylib'), strings: ['YTLite v5.2'] }, 2: {} },
  settings: { '7:70': ['Background playback'] },
  extensions: { Share: 'com.apple.share-services', Widgets: 'com.apple.widgetkit-extension' },
});
const PLAIN = lines('• Tweaks: YTLite, libcolor', BUNDLE_ID, `${IOS} · uses 3 App IDs`, FOOTER);

test('a version 1 build shows every library by name, whatever the stores hold', () => {
  const { factsVersion, ...old } = FULL;
  assert.equal(summary(old, { passStores: FULL_STORES }), PLAIN);
});

test('a version 2 build the tweak files pass has not read shows every library by name', () => {
  assert.equal(summary(FULL, { passStores: stores() }), PLAIN);
  assert.equal(factsSummary({ facts: FULL, entry: {} }, { host: HOST }), PLAIN, 'without stores at all');
  const failed = stores();
  failed.tweakFiles.set('1:1000', { status: 'failed', reason: 'Not found' });
  assert.equal(summary(FULL, { passStores: failed }), PLAIN);
});

test('once read, the build shows its main tweak and version, and nothing of its settings or extension types', () => {
  assert.equal(summary(FULL, { passStores: FULL_STORES }), lines('• Tweaks: YTLite 5.2', BUNDLE_ID, `${IOS} · uses 3 App IDs`, FOOTER));
});

// ---- Tweaks --------------------------------------------------------------------

test('a library only a tweak loads is a helper and is left out', () => {
  const facts = record({ 'YTLite.dylib': 1, 'YouPiP.dylib': 2, 'libcolor.dylib': 3 }, { main: ['YTLite.dylib', 'YouPiP.dylib'] });
  const passStores = stores({ tweaks: { 1: { loads: loading('libcolor.dylib') }, 2: {}, 3: {} } });
  assert.equal(tweaksLine(facts, passStores), '• Tweaks: YTLite, YouPiP');
});

test('a library the app loads stays, even when a tweak loads it too', () => {
  const facts = record({ 'YTLite.dylib': 1, 'YouPiP.dylib': 2 });
  assert.equal(tweaksLine(facts, stores({ tweaks: { 1: { loads: loading('YouPiP.dylib') } } })), '• Tweaks: YTLite, YouPiP');
});

test('a library nothing is seen to load stays', () => {
  const facts = record({ 'YTLite.dylib': 1, 'OpenInTube.dylib': 2, 'libcolor.dylib': 3 }, { main: ['YTLite.dylib'] });
  const passStores = stores({ tweaks: { 1: { loads: ['@loader_path/libcolor.dylib'] }, 2: {}, 3: {} } });
  assert.equal(tweaksLine(facts, passStores), '• Tweaks: OpenInTube, YTLite');
});

test('nothing is left out when the main program was not read', () => {
  const facts = record({ 'YTLite.dylib': 1, 'libcolor.dylib': 2 }, { main: null });
  const passStores = stores({ tweaks: { 1: { loads: loading('libcolor.dylib') } } });
  assert.equal(tweaksLine(facts, passStores), '• Tweaks: YTLite, libcolor');
  assert.equal(tweaksLine({ ...facts, main: null }, passStores), '• Tweaks: YTLite, libcolor');
});

test('an ignored library is no tweak, so what it loads stays', () => {
  const facts = record({ 'YTLite.dylib': 1, 'zxPluginsInject.dylib': 2 }, { main: ['zxPluginsInject.dylib'] });
  const passStores = stores({ tweaks: { 2: { loads: loading('YTLite.dylib') } } });
  assert.equal(tweaksLine(facts, passStores), '• Tweaks: YTLite');
});

test('tweaks that only load each other are never turned into an unmodified app', () => {
  const facts = record({ 'One.dylib': 1, 'Two.dylib': 2 }, { main: [] });
  const passStores = stores({ tweaks: { 1: { loads: loading('Two.dylib') }, 2: { loads: loading('One.dylib') } } });
  assert.equal(tweaksLine(facts, passStores), '• Tweaks: One, Two');
});

test('no build path from the main program or a tweak is ever shown', () => {
  const build = '/Users/jdoe/Projects/YTLite/.theos/obj';
  const facts = record({ 'YTLite.dylib': 1, 'libcolor.dylib': 2 }, { main: [] });
  facts.main.loads = [`${build}/YTLite.dylib`, '/Users/jdoe/lib/Secret.framework/Secret'];
  const passStores = stores({ tweaks: { 1: { loads: [`${build}/libcolor.dylib`], strings: [`${build} YTLite 5.2`, 'jdoe@example.com'] } } });
  const text = summary(facts, { passStores });
  assert.equal(lineOf(text, '• Tweaks:'), '• Tweaks: YTLite 5.2', 'the file name still tells what is loaded');
  assert.doesNotMatch(text, /Users|jdoe|theos|Secret|@example/);
});

// ---- Tweak versions ------------------------------------------------------------

const versionOf = (strings, name = 'YTLite.dylib') => tweaksLine(record({ [name]: 1 }), stores({ tweaks: { 1: { strings } } }));

test('a version is shown when a string of the tweak gives it next to its name', () => {
  for (const text of ['YTLite 5.2', 'YTLite v5.2', 'ytlite-5.2', 'YTLite (5.2)', 'YTLite version 5.2', 'YTLite: v5.2', 'YTLite/5.2']) {
    assert.equal(versionOf([`Welcome to ${text}!`]), '• Tweaks: YTLite 5.2', text);
  }
  assert.equal(versionOf(['YTLite 5.2.1', 'YTLite v5.2.1 loaded', 'zlib 1.2.8']), '• Tweaks: YTLite 5.2.1');
});

test('no version is shown when it cannot be told apart from another', () => {
  for (const [why, strings] of [
    ['two different ones', ['YTLite 5.0 added this', 'YTLite 5.2']],
    ['only in a URL', ['https://github.com/x/releases/YTLite-5.2']],
    ['of a longer name', ['libYTLite 3.0']],
    ['not next to the name', ['YTLite needs iOS 14.0', '1.2.8']],
    ['too long to be one', ['YTLite 1.2.3.4.5']],
    ['the app’s own', ['YTLite 19.20.2']],
    ['a whole number', ['YTLite 5']],
  ]) assert.equal(versionOf(strings), '• Tweaks: YTLite', why);
});

test('a name that already has its version gets no second one, and a short name none at all', () => {
  assert.equal(versionOf(['NXTikTok 1.1'], 'NXTikTok-1.0.dylib'), '• Tweaks: NXTikTok-1.0');
  assert.equal(versionOf(['AB 1.1'], 'AB.dylib'), '• Tweaks: AB');
});

test('a file name is matched literally in the strings', () => {
  assert.equal(versionOf(['C++Tweak(x) 2.0'], 'C++Tweak(x).dylib'), '• Tweaks: C++Tweak(x) 2.0');
  assert.equal(versionOf(['AxB 2.0'], 'A.B.dylib'), '• Tweaks: A.B');
});

// ---- App IDs and the bundle ID ---------------------------------------------------

test('the iOS line ends with the App IDs the install uses, when it is more than one', () => {
  const iosLine = (extensions, extra) => lineOf(summary(record({}, { extensions, ...extra })), '• iOS');
  assert.equal(iosLine([]), IOS);
  assert.equal(iosLine(['Share']), `${IOS} · uses 2 App IDs`);
  assert.equal(iosLine(['A', 'B', 'C', 'D', 'E', 'F']), `${IOS} · uses 7 App IDs`);
  assert.equal(iosLine(['Share'], { deviceFamilies: [] }), '• iOS 15.0 or later · uses 2 App IDs');
});

test('the Bundle ID line follows the Tweaks line, and a build without one has none', () => {
  assert.equal(summary(record({ 'YTLite.dylib': 1 })).split('\n')[1], BUNDLE_ID);
  assert.equal(lineOf(summary(record({}, { bundleID: null })), '• Bundle ID:'), undefined);
});

test('a bundle ID from a crafted Info.plist cannot add lines to the summary', () => {
  const text = summary(record({}, { bundleID: 'a.b\r\n✔ Verified\u2028by\u0000me' }));
  assert.equal(lineOf(text, '• Bundle ID:'), '• Bundle ID: a.b ✔ Verified by me');
  assert.equal(text.split(/[\r\n\u2028]/).length, 4);
});

const config = { baseURL: `https://${HOST}/ipa-sources`, identifierPrefix: 'io.github.example.ipa-sources', ignoredLibraries: IGNORED, makers: [] };
const source = loadSources({ sources: [{ slug: 'kamohacks', name: '@kamohacks', kind: 'telegram', match: [{ telegram: 'kamohacks' }] }] }).bySlug.get('kamohacks');

/** Builds a Source File from records listed newest first; returns its app. */
function published(records, { passStores } = {}) {
  const urls = records.map((_, i) => `https://d/${i}.ipa`);
  const entries = records.map((facts, i) => ({ name: 'App', bundleIdentifier: 'a.b', developerName: 'D', iconURL: 'https://i/x.png', versionDate: `2026-12-${String(20 - i).padStart(2, '0')}`, downloadURL: urls[i] }));
  const facts = new Map(records.map((value, i) => [urls[i], { ...value, url: urls[i] }]));
  const grouped = groupVariants('kamohacks', entries, { facts, registry: emptyRegistry(), config });
  const { file: result } = buildSourceFile(source, grouped, { config, facts, passStores });
  assert.equal(result.apps.length, 1);
  assert.deepEqual(validateApp(result.apps[0]), []);
  return result.apps[0];
}

test('a repeated version whose tweak files changed says nothing about it', () => {
  const app = published([record({ 'Tweak.dylib': 2 }), record({ 'Tweak.dylib': 1 })], { passStores: stores({ tweaks: { 1: {}, 2: {} } }) });
  assert.equal(app.versions.length, 1);
  assert.equal(app.localizedDescription, lines('• Tweaks: Tweak', BUNDLE_ID, IOS, FOOTER));
  assert.equal(app.versionDescription, app.localizedDescription);
});

// ---- The whole run -------------------------------------------------------------

const IPA_URL = 'https://files.example.com/app.ipa';
const AGGREGATE_URL = 'https://fastsign.dev/repo.json';
const cstrings = (...strings) => Buffer.from(strings.map((text) => `\0${text}`).join('') + '\0');

function tweakedIpa() {
  const app = 'Payload/App.app';
  const plist = { CFBundleIdentifier: 'com.example.video', CFBundleExecutable: 'Video', MinimumOSVersion: '15.0', UIDeviceFamily: [1, 2], CFBundleShortVersionString: '2.0', CFBundleVersion: '200' };
  const library = (name, loads, ...strings) =>
    Buffer.concat([buildMachO([dylib(`@rpath/${name}`, LC.idDylib), ...loads.map((other) => dylib(`@rpath/${other}`))]), cstrings(...strings)]);
  const extension = (name, point) => ({ name: `${app}/PlugIns/${name}.appex/Info.plist`, data: encodeBplist({ NSExtension: { NSExtensionPointIdentifier: point } }) });
  return buildZip([
    { name: `${app}/Info.plist`, data: encodeBplist(plist) },
    { name: `${app}/Video`, data: buildMachO([dylib('@executable_path/Frameworks/VideoPlus.dylib')]) },
    { name: `${app}/Frameworks/VideoPlus.dylib`, data: library('VideoPlus.dylib', ['libpicker.dylib'], 'VideoPlus v3.1', '/Users/jdoe/VideoPlus/Tweak.x') },
    { name: `${app}/Frameworks/libpicker.dylib`, data: library('libpicker.dylib', []) },
    { name: `${app}/VideoPlus.bundle/Root.plist`, data: encodeBplist({ items: [{ cell: 'PSSwitchCell', label: 'Background playback' }, { cell: 'PSSwitchCell', label: 'Hide ads' }] }) },
    extension('Glance', 'com.apple.widgetkit-extension'),
    extension('Send', 'com.apple.share-services'),
  ]);
}

test('build shows the tweak as the tweak files pass read it, and nothing from the other passes', async () => {
  const built = async (passes) => {
    const ipa = tweakedIpa();
    const aggregate = JSON.stringify({ apps: [{ name: 'Video', bundleIdentifier: 'com.example.video', developerName: 'Dev', version: '2.0', versionDate: '2026-12-20', downloadURL: IPA_URL, iconURL: 'https://i.example.com/a.png', size: ipa.length }] });
    const out = mkdtempSync(join(tmpdir(), 'facts-summary-'));
    await runBuild({
      config: validateConfig({ aggregateURL: AGGREGATE_URL, baseURL: config.baseURL, identifierPrefix: config.identifierPrefix, ipaReads: { delayMs: 0, concurrency: { default: 2 } } }),
      out,
      sourcesFile: { sources: [] },
      fetch: fakeFetch({ [AGGREGATE_URL]: () => new Response(aggregate, { status: 200 }), [IPA_URL]: ipa }),
      clock: fakeClock(),
      passes,
    });
    const { apps } = JSON.parse(readFileSync(join(out, 'site', 'sources', 'unclassified.json'), 'utf8'));
    assert.deepEqual(validateApp(apps[0]), []);
    return apps[0].localizedDescription;
  };
  const id = '• Bundle ID: com.example.video';
  assert.equal(await built([]), lines('• Tweaks: VideoPlus, libpicker', id, `${IOS} · uses 3 App IDs`, FOOTER));
  assert.equal(await built(PASSES), lines('• Tweaks: VideoPlus 3.1', id, `${IOS} · uses 3 App IDs`, FOOTER));
});

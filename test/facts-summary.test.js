// The Facts Summary with what the passes read (spec "Facts Summary"): main tweaks and their versions, Features,
// extension types and "Tweak updated". A version 1 build, or one the passes have not read, keeps the plain layout.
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

// ---- Unchanged until there is something to show --------------------------------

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
const PLAIN = lines('• Tweaks: YTLite, libcolor', '• Extensions: 2 (Share, Widgets) · uses 3 App IDs', IOS, FOOTER);
const previousOf = (facts) => ({ facts, url: 'https://d/old.ipa' });

test('a version 1 build keeps the plain layout, whatever the stores hold', () => {
  const { factsVersion, ...old } = FULL;
  const previous = previousOf(record({ 'YTLite.dylib': 9, 'libcolor.dylib': 2 }));
  assert.equal(summary(old, { passStores: FULL_STORES, previous }), PLAIN);
});

test('a version 2 build the passes have not read keeps the plain layout', () => {
  const previous = previousOf(record({ 'YTLite.dylib': 9, 'libcolor.dylib': 2 }));
  assert.equal(summary(FULL, { passStores: stores(), previous }), PLAIN);
  assert.equal(factsSummary({ facts: FULL, entry: {} }, { host: HOST, previous }), PLAIN, 'without stores at all');
  const failed = stores();
  failed.tweakFiles.set('1:1000', { status: 'failed', reason: 'Not found' });
  failed.settingsBundles.set('7:70', { status: 'unreadable' });
  failed.extensionTypes.set('a.b/Share', { status: 'failed' });
  assert.equal(summary(FULL, { passStores: failed, previous }), PLAIN);
});

test('once read, the build shows its main tweak, its Features and what its extensions are', () => {
  assert.equal(summary(FULL, { passStores: FULL_STORES }), lines(
    '• Tweaks: YTLite 5.2',
    '• Features: Background playback',
    '• Extensions: Widget, Share · uses 3 App IDs',
    IOS,
    FOOTER,
  ));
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

// ---- Features ------------------------------------------------------------------

const rootPlist = (bundle, checksum) => ({ path: `${bundle}.bundle/Root.plist`, crc32: checksum, size: 70 });
const withBundles = (...bundles) => record({ 'YTLite.dylib': 1, 'YouPiP.dylib': 2 }, { tweakFiles: bundles.map(([name, checksum]) => rootPlist(name, checksum)) });
const featuresLine = (facts, settings) => lineOf(summary(facts, { passStores: stores({ settings }) }), '• Features:');
const names = (count, start = 1) => Array.from({ length: count }, (_, i) => `Feature ${start + i}`);

test('Features are cut at 8, then "and N more"', () => {
  const facts = withBundles(['YTLite', 7]);
  assert.equal(featuresLine(facts, { '7:70': names(8) }), `• Features: ${names(8).join(', ')}`);
  assert.equal(featuresLine(facts, { '7:70': names(48) }), `• Features: ${names(8).join(', ')}… and 40 more`);
  assert.equal(featuresLine(facts, { '7:70': names(9) }), `• Features: ${names(8).join(', ')}… and 1 more`);
});

test('no Features line without a Settings Bundle that was read and names something', () => {
  assert.equal(featuresLine(record({ 'YTLite.dylib': 1 }), { '7:70': ['A'] }), undefined, 'no bundle');
  assert.equal(featuresLine(withBundles(['YTLite', 7]), {}), undefined, 'not read yet');
  assert.equal(featuresLine(withBundles(['YTLite', 7]), { '7:70': [] }), undefined, 'names nothing');
  const sdkOnly = record({ 'libsubstrate.dylib': 1 }, { tweakFiles: [rootPlist('SDK', 7)] });
  assert.equal(featuresLine(sdkOnly, { '7:70': ['Address'] }), undefined, 'only ignored libraries');
});

test('with several bundles, those named after a listed tweak come first, in the Tweaks line’s order', () => {
  const facts = withBundles(['ALBBAdress', 7], ['YouPiP', 8], ['YTLitePrefs', 9]);
  const settings = { '7:70': ['Address', 'City'], '8:70': ['Picture in picture'], '9:70': ['Hide Shorts', 'picture in Picture'] };
  assert.equal(featuresLine(facts, settings), '• Features: Hide Shorts, picture in Picture, Address, City');
});

test('a Feature that names a person or an address is left out, and not counted', () => {
  const labels = ['Hide ads', 'Built in /Users/jdoe/work', 'jdoe@example.com', 'Follow @jdoe', '@jdoe', 'https://example.com', 'www.example.com', 'Retina @2x images'];
  assert.equal(featuresLine(withBundles(['YTLite', 7]), { '7:70': labels }), '• Features: Hide ads, Retina @2x images');
});

// ---- Extensions ----------------------------------------------------------------

const extensionsLine = (extensions, types) => lineOf(summary(record({}, { extensions }), { passStores: stores({ extensions: types }) }), '• Extensions:');

test('extension types replace folder names, and an unknown one keeps its folder name', () => {
  const line = extensionsLine(['OpenInYTKACE', 'Share', 'TodayWidget', 'Widgets'], {
    Share: 'com.apple.share-services',
    TodayWidget: 'com.apple.widget-extension',
    Widgets: 'com.apple.widgetkit-extension',
  });
  assert.equal(line, '• Extensions: 2 widgets, Share, OpenInYTKACE · uses 5 App IDs');
});

test('a type that has no label is "Other", and a label added later applies to records read before', () => {
  const line = extensionsLine(['A', 'B', 'C'], { A: 'com.example.new', B: 'com.apple.securecapture', C: 'com.apple.ar.viewer' });
  assert.equal(line, '• Extensions: Lock Screen camera, AR viewer, Other · uses 4 App IDs');
});

test('many folder names of unknown type are cut at three', () => {
  const line = extensionsLine(['A', 'B', 'C', 'D', 'E', 'S'], { S: 'com.apple.share-services' });
  assert.equal(line, '• Extensions: Share, A, B, C and 2 more · uses 7 App IDs');
});

test('with no type read, or no bundle ID, the folder names stay as before', () => {
  assert.equal(extensionsLine(['A', 'B', 'C', 'D'], {}), '• Extensions: 4 (A, B, C…) · uses 5 App IDs');
  const unchecked = record({}, { extensions: ['Share'], bundleID: null });
  const passStores = stores({ extensions: { Share: 'com.apple.share-services' } });
  assert.equal(lineOf(summary(unchecked, { passStores }), '• Extensions:'), '• Extensions: 1 (Share) · uses 2 App IDs');
  assert.equal(extensionsLine([], {}), undefined);
});

// ---- Tweak updated -------------------------------------------------------------

const config = { baseURL: `https://${HOST}/ipa-sources`, identifierPrefix: 'io.github.example.ipa-sources', ignoredLibraries: IGNORED, makers: [] };
const source = loadSources({ sources: [{ slug: 'kamohacks', name: '@kamohacks', kind: 'telegram', match: [{ telegram: 'kamohacks' }] }] }).bySlug.get('kamohacks');

/** Builds a Source File from records listed newest first; returns its app and every version's summary. */
function published(records, { passStores, urls = records.map((_, i) => `https://d/${i}.ipa`) } = {}) {
  const entries = records.map((facts, i) => ({ name: 'App', bundleIdentifier: 'a.b', developerName: 'D', iconURL: 'https://i/x.png', versionDate: `2026-12-${String(20 - i).padStart(2, '0')}`, downloadURL: urls[i] }));
  const facts = new Map(records.map((value, i) => [urls[i], { ...value, url: urls[i] }]));
  const grouped = groupVariants('kamohacks', entries, { facts, registry: emptyRegistry(), config });
  const { file: result } = buildSourceFile(source, grouped, { config, facts, passStores });
  assert.equal(result.apps.length, 1);
  assert.deepEqual(validateApp(result.apps[0]), []);
  return result.apps[0];
}
const read = stores({ tweaks: { 1: {}, 2: {}, 3: {}, 4: {} } });
const updated = (app) => app.versions.map((version) => /^• Tweak updated$/m.test(version.localizedDescription));

test('"Tweak updated" marks a build whose tweak files changed under the same version', () => {
  const app = published([record({ 'Tweak.dylib': 2 }), record({ 'Tweak.dylib': 1 })], { passStores: read });
  assert.deepEqual(updated(app), [true], 'the older build of this version is not published');
  assert.match(app.localizedDescription, /^• Tweaks: Tweak\n• Tweak updated\n/);
  assert.equal(app.versionDescription, app.localizedDescription);
});

test('a settings file or a renamed tweak that changed counts too', () => {
  const plist = (checksum) => ({ tweakFiles: [rootPlist('Tweak', checksum)] });
  assert.deepEqual(updated(published([record({ 'Tweak.dylib': 1 }, plist(8)), record({ 'Tweak.dylib': 1 }, plist(7))], { passStores: read })), [true]);
  assert.deepEqual(updated(published([record({ 'Tweak-1.1.dylib': 2 }), record({ 'Tweak-1.0.dylib': 1 })], { passStores: read })), [true]);
  assert.deepEqual(updated(published([record({ 'Tweak-1.1.dylib': 1 }), record({ 'Tweak-1.0.dylib': 1 })], { passStores: read })), [false]);
});

test('no "Tweak updated" when the tweak files are the same or only an ignored library changed', () => {
  assert.deepEqual(updated(published([record({ 'Tweak.dylib': 1 }), record({ 'Tweak.dylib': 1 })], { passStores: read })), [false]);
  const builds = [record({ 'Tweak.dylib': 1, 'libsubstrate.dylib': 3 }), record({ 'Tweak.dylib': 1, 'libsubstrate.dylib': 4 })];
  assert.deepEqual(updated(published(builds, { passStores: read })), [false]);
});

test('no "Tweak updated" against another version, or when there is nothing to compare with', () => {
  const app = published([record({ 'Tweak.dylib': 2 }, { buildVersion: '2' }), record({ 'Tweak.dylib': 1 })], { passStores: read });
  assert.deepEqual(updated(app), [false, false]);
  assert.deepEqual(updated(published([record({ 'Tweak.dylib': 2 })], { passStores: read })), [false]);
  const { tweakFiles, factsVersion, ...old } = record({ 'Tweak.dylib': 1 });
  assert.deepEqual(updated(published([record({ 'Tweak.dylib': 2 }), old], { passStores: read })), [false]);
});

test('the same file listed twice is one build: the one before it is compared', () => {
  const newest = record({ 'Tweak.dylib': 2 });
  const app = published([newest, newest, record({ 'Tweak.dylib': 1 })], { passStores: read, urls: ['https://d/a.ipa', 'https://d/a.ipa', 'https://d/b.ipa'] });
  assert.deepEqual(updated(app), [true]);
});

test('a Source File built with empty pass stores is the one built without any', () => {
  const records = [record({ 'YTLite.dylib': 2, 'libcolor.dylib': 3 }, { extensions: ['Share'] }), record({ 'YTLite.dylib': 1, 'libcolor.dylib': 3 }, { extensions: ['Share'] })];
  // The same records as they were before version 2.
  const before = records.map(({ factsVersion, tweakFiles, main, ...old }) => old);
  assert.deepEqual(published(records, { passStores: stores() }), published(before));
  assert.deepEqual(published(records), published(before));
  assert.equal(published(records).localizedDescription.split('\n──')[0], lines('• Tweaks: YTLite, libcolor', '• Extensions: 1 (Share) · uses 2 App IDs', IOS, FOOTER));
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

test('build shows what the passes read, and the plain layout without them', async () => {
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
  assert.equal(await built([]), lines('• Tweaks: VideoPlus, libpicker', '• Extensions: 2 (Glance, Send) · uses 3 App IDs', IOS, FOOTER));
  assert.equal(await built(PASSES), lines('• Tweaks: VideoPlus 3.1', '• Features: Background playback, Hide ads', '• Extensions: Widget, Share · uses 3 App IDs', IOS, FOOTER));
});

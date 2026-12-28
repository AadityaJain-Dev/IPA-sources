import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { cleanAggregate } from '../src/aggregate.js';
import { loadSources, classifyEntries } from '../src/sources.js';
import { emptyRegistry, groupVariants } from '../src/variants.js';
import { buildSourceFile, validateApp, validateSourceFile, factsSummary, saysTrollStoreOnly, cleanURL, storeDate, cleanTint, cleanScreenshots } from '../src/source-file.js';

const raw = JSON.parse(await readFile(new URL('./fixtures/repo.json', import.meta.url), 'utf8'));
const config = {
  baseURL: 'https://example.github.io/ipa-sources',
  identifierPrefix: 'io.github.example.ipa-sources',
  ignoredLibraries: ['libsubstrate'],
  makers: ['ipavault'],
};
const aggregate = cleanAggregate(raw, { stripDescriptionPatterns: ['\\s*Get pinged when any of your tweaks update\\. Free on Discord:\\s*https://discord\\.gg/mnJjP5qJRC\\s*$'] });
const sources = loadSources({
  sources: [
    { slug: 'ipavault', name: '@ipavault', kind: 'telegram', match: [{ telegram: 'ipavault' }] },
    { slug: 'kamohacks', name: '@kamohacks', kind: 'telegram', match: [{ telegram: 'kamohacks' }] },
    { slug: 'cypwn', name: 'CyPwn IPA Library', kind: 'repository', website: 'https://ipa.cypwn.xyz', match: [{ host: 'ipa.cypwn.xyz' }] },
    { slug: 'apptesters', name: 'AppTesters IPA Repo', kind: 'repository', match: [{ github: 'apptesters-org/AppTesters_Repo' }] },
  ],
});
const { bySlug } = classifyEntries(aggregate.apps, sources);
const urlOf = (name, n = 0) => aggregate.apps.filter((a) => a.name === name)[n].downloadURL;

const ok = (url, extra) => [url, { url, status: 'ok', size: 128_000_000, minOSVersion: '15.0', deviceFamilies: ['iphone', 'ipad'], extensions: [], libraries: [], ...extra }];
const facts = new Map([
  ok(urlOf('YouTube (YTPlus 6.0.3)'), { bundleID: 'com.google.ios.youtube', version: '19.20.2', buildVersion: '19.20.2', libraries: ['YTLite.dylib', 'libsubstrate.dylib'], extensions: ['A', 'B', 'C', 'D'] }),
  ok(urlOf('YouTube (YTPlus 6.0.2)'), { bundleID: 'com.google.ios.youtube', version: '19.20.2', buildVersion: '19.20.2', libraries: ['YTLite.dylib'], extensions: ['A'] }),
  ok(urlOf('Spotify', 0), { bundleID: 'com.spotify.client', version: '9.2.10', buildVersion: '1', libraries: ['EeveeSpotify.dylib'], extensions: ['Widget'], deviceFamilies: ['iphone'] }),
  ok(urlOf('Spotify', 1), { bundleID: 'com.spotify.client', version: '9.2.10', buildVersion: '1', libraries: ['EeveeSpotify.dylib'], extensions: [], deviceFamilies: ['iphone'] }),
  ok(urlOf('Car Parking'), { bundleID: 'com.olzhas.carparking.multyplayer', version: '4.10.0', buildVersion: '4.10.0', size: 900_000_000, deviceFamilies: ['ipad'] }),
]);

function build(slug, { entries = bySlug.get(slug), storeScreenshots } = {}) {
  const source = sources.bySlug.get(slug);
  const grouped = groupVariants(slug, entries, { facts, registry: emptyRegistry(), config });
  return buildSourceFile(source, grouped, { config, facts, iconURL: `${config.baseURL}/icons/${slug}.jpg`, storeScreenshots });
}

test('top level of a Source File', () => {
  const { file } = build('ipavault');
  assert.equal(file.name, '@ipavault');
  assert.equal(file.identifier, 'io.github.example.ipa-sources.ipavault');
  assert.equal(file.sourceURL, 'https://example.github.io/ipa-sources/sources/ipavault.json');
  assert.equal(file.subtitle, 'Telegram channel');
  assert.equal(file.website, 'https://t.me/ipavault');
  assert.equal(file.iconURL, 'https://example.github.io/ipa-sources/icons/ipavault.jpg');
  assert.deepEqual(file.news, []);
  assert.deepEqual(JSON.parse(JSON.stringify(file)), file, 'plain JSON');
});

test('a repeated version keeps the newest build only, and the IPA\'s facts win', () => {
  const { file, stats } = build('ipavault');
  const youtube = file.apps.find((app) => app.bundleIdentifier === 'com.google.ios.youtube');
  assert.equal(youtube.versions.length, 1);
  assert.equal(youtube.versions[0].date, '2026-12-21');
  assert.equal(youtube.size, 128_000_000);
  assert.equal(youtube.minOSVersion, '15.0');
  assert.equal(youtube.buildVersion, undefined, 'legacy top level has no buildVersion');
  assert.equal(youtube.versions[0].buildVersion, '19.20.2');
  assert.equal(stats.duplicateVersions, 1);
});

test('the hidden "No Plugins" Spotify becomes its own app with a distinct name', () => {
  const { file } = build('ipavault');
  const spotify = file.apps.filter((app) => app.bundleIdentifier.startsWith('com.spotify.client'));
  assert.deepEqual(spotify.map((app) => app.name).sort(), ['Spotify', 'Spotify (No Plugins)']);
  assert.equal(new Set(file.apps.map((app) => app.bundleIdentifier)).size, file.apps.length, 'unique bundle IDs');
});

const HOST = 'example.github.io';
const FOOTER = `✔ Verified from the IPA · ${HOST}`;
const PARTLY = `✔ Partly verified from the IPA (file list only) · ${HOST}`;
const CHANGED_ID = '⚠ Listed under a changed bundle ID, so each different build of this app is listed and updated separately. AltStore can\'t install it. In SideStore turn off Settings → Advanced → User Customizations → Bundle Identifier Check.';

test('the Facts Summary leads every description', () => {
  const { file } = build('ipavault');
  const youtube = file.apps.find((app) => app.bundleIdentifier === 'com.google.ios.youtube');
  assert.equal(youtube.localizedDescription, [
    '• Tweaks: YTLite',
    '• Bundle ID: com.google.ios.youtube',
    '• iOS 15.0 or later · iPhone, iPad · uses 5 App IDs',
    FOOTER,
    '──────────',
    'A test app.',
  ].join('\n'));
  assert.equal(youtube.versions[0].localizedDescription, youtube.localizedDescription);
  assert.ok(!file.apps.some((app) => /discord\.gg/.test(JSON.stringify(app))), 'promo stripped');
});

test('the changed bundle ID note is on the derived-ID Variant only, above the facts', () => {
  const { file } = build('ipavault');
  const keeper = file.apps.find((app) => app.bundleIdentifier === 'com.spotify.client');
  const derived = file.apps.find((app) => app.bundleIdentifier.startsWith('com.spotify.client.'));
  for (const text of [keeper.localizedDescription, keeper.versionDescription, ...keeper.versions.map((v) => v.localizedDescription)]) {
    assert.doesNotMatch(text, /changed bundle ID/);
  }
  for (const text of [derived.localizedDescription, derived.versionDescription, ...derived.versions.map((v) => v.localizedDescription)]) {
    assert.equal(text.split('\n')[0], CHANGED_ID);
  }
});

test('a derived-ID Variant shows the IPA\'s real bundle ID, the one it installs as', () => {
  const { file } = build('ipavault');
  const derived = file.apps.find((app) => app.bundleIdentifier.startsWith('com.spotify.client.'));
  for (const text of [derived.localizedDescription, derived.versionDescription, ...derived.versions.map((v) => v.localizedDescription)]) {
    assert.match(text, /^• Bundle ID: com\.spotify\.client$/m);
  }
});

test('before anything is verified, the provisional real ID has no note and a provisional derived ID has one', () => {
  const source = sources.bySlug.get('ipavault');
  const entry = (name, n) => ({ name, bundleIdentifier: 'a.b', version: String(n), versionDate: `2026-01-0${n}`, downloadURL: `https://d/${n}.ipa`, iconURL: 'https://i/x.png' });
  const unread = new Map();
  const grouped = groupVariants('ipavault', [entry('App', 2), entry('App', 3), entry('App Plus', 1)], { facts: unread, registry: emptyRegistry(), config });
  const { file } = buildSourceFile(source, grouped, { config, facts: unread });
  const notes = Object.fromEntries(file.apps.map((app) => [app.bundleIdentifier, app.localizedDescription.includes(CHANGED_ID)]));
  assert.deepEqual(notes, { 'a.b': false, 'a.b.app-plus': true });
});

test('every Source File passes validateApp', () => {
  const slugs = [...bySlug.keys()].filter((slug) => sources.bySlug.has(slug));
  assert.ok(slugs.length >= 4);
  for (const slug of slugs) {
    for (const app of build(slug).file.apps) assert.deepEqual(validateApp(app), [], `${slug}: ${app.name}`);
  }
});

test('labels: iPad-only and TrollStore builds; invalid apps are dropped and reported', () => {
  const kamo = build('kamohacks');
  const parking = kamo.file.apps.find((app) => app.bundleIdentifier === 'com.olzhas.carparking.multyplayer');
  assert.equal(parking.name, 'Car Parking (iPad)');
  assert.match(parking.localizedDescription, /⚠ Not made for iPhone/);
  assert.deepEqual(kamo.dropped.map((d) => [d.name, d.problems]), [['Broken Icon', ['iconURL is not a valid URL']]]);

  const cypwn = build('cypwn');
  assert.equal(cypwn.file.apps[0].name, 'LocSim_1.4.1k_TS (TrollStore)');
  assert.match(cypwn.file.apps[0].localizedDescription, /^⚠ Not yet verified/);
  assert.doesNotMatch(cypwn.file.apps[0].localizedDescription, /Bundle ID:/, 'an unverified build has no bundle ID line');
  assert.match(cypwn.file.apps[0].localizedDescription, /⚠ Source says: TrollStore\/Jailbreak only/);
  assert.equal(cypwn.file.website, 'https://ipa.cypwn.xyz');
});

test('versions are newest first even when the Aggregate Repo lists them out of order', () => {
  const { file } = build('apptesters');
  const fitia = file.apps.find((app) => app.bundleIdentifier === 'com.ulisesolave.Fitia');
  assert.deepEqual(fitia.versions.map((v) => v.version), ['25.5', '25.4.5']);
  assert.equal(fitia.version, '25.5');
  assert.equal(fitia.fullDate, '20261217000000');
  assert.equal(file.apps.every((app) => validateApp(app).length === 0), true);
});

test('validateApp rejects every fatal case from the spec', () => {
  const good = { name: 'A', bundleIdentifier: 'a.b', developerName: 'D', localizedDescription: 'x', iconURL: 'https://i/x.png', versions: [{ version: '1', date: '2026-01-01', downloadURL: 'https://d/a.ipa', size: 1 }] };
  assert.deepEqual(validateApp(good), []);
  const cases = {
    'missing name': { name: '' },
    'missing bundleIdentifier': { bundleIdentifier: undefined },
    'missing developerName': { developerName: ' ' },
    'missing localizedDescription': { localizedDescription: '' },
    'iconURL is not a valid URL': { iconURL: 'nope' },
    'no versions': { versions: [] },
    'a version has no version string': { versions: [{ ...good.versions[0], version: 1 }] },
    'bad date': { versions: [{ ...good.versions[0], date: 'yesterday' }] },
    'bad downloadURL': { versions: [{ ...good.versions[0], downloadURL: 'ftp://x' }] },
    'size is not an integer': { versions: [{ ...good.versions[0], size: 1.5 }] },
    'minOSVersion is not a string': { versions: [{ ...good.versions[0], minOSVersion: 15 }] },
    'bad tintColor': { tintColor: 'blue' },
    'bad tintColor (8 digits: AltStore reads ARGB, Feather RGBA)': { tintColor: 'FF000080' },
    'bad date (fractional seconds: AltStore and SideStore cannot read them)': { versions: [{ ...good.versions[0], date: '2026-01-01T10:00:00.000Z' }] },
    'bad screenshots (an iPad screenshot without a size)': { screenshots: { ipad: ['https://i/1.png'] } },
    'bad screenshots (not a URL)': { screenshotURLs: ['nope'] },
    'has marketplaceID': { marketplaceID: 'x' },
    'repeated version': { versions: [good.versions[0], good.versions[0]] },
  };
  for (const [label, change] of Object.entries(cases)) {
    const problem = label.replace(/ \(.*\)$/, '');
    assert.ok(validateApp({ ...good, ...change }).some((p) => p.startsWith(problem)), label);
  }
  assert.deepEqual(validateApp({ ...good, tintColor: '#1a2B3c', versions: [{ ...good.versions[0], date: '2026-01-01T10:00:00Z' }] }), []);
  assert.deepEqual(validateApp({ ...good, versions: [{ ...good.versions[0], date: '2026-01-01T10:00:00+05:30' }] }), []);
});

test('dates are written in the two forms every Store reads: a plain date, or whole seconds with a time zone', () => {
  assert.equal(storeDate('2026-12-21'), '2026-12-21');
  assert.equal(storeDate('2026-12-21T10:20:30.123Z'), '2026-12-21T10:20:30Z');
  assert.equal(storeDate('2026-12-21T10:20:30+05:30'), '2026-12-21T04:50:30Z');
  assert.equal(storeDate('yesterday'), null);
  assert.equal(storeDate(1735000000), null);
});

test('tint colours are six hex digits: three are widened, eight are left out', () => {
  assert.equal(cleanTint('#1A2b3C'), '1A2b3C');
  assert.equal(cleanTint('f80'), 'ff8800');
  assert.equal(cleanTint('FF000080'), null, 'AltStore reads ARGB and Feather RGBA');
  assert.equal(cleanTint('blue'), null);
  assert.equal(cleanTint(undefined), null);
});

test('screenshots are rewritten into the one shape every Store reads', () => {
  const good = { name: 'A', bundleIdentifier: 'a.b', developerName: 'D', localizedDescription: 'x', iconURL: 'https://i/x.png', versions: [{ version: '1', date: '2026-01-01', downloadURL: 'https://d/a.ipa', size: 1 }] };
  assert.deepEqual(cleanScreenshots({}), {});
  assert.deepEqual(cleanScreenshots({ screenshotURLs: ['https://i/1.png', 'nope', 7] }), { screenshotURLs: ['https://i/1.png'] });
  assert.deepEqual(cleanScreenshots({ screenshots: ['https://i/1.png', { imageURL: 'https://i/2.png', width: 1290, height: 2796 }, { imageURL: 'https://i/3.png', width: 99999, height: 1 }, { nope: 1 }] }), {
    screenshots: { iphone: ['https://i/1.png', { imageURL: 'https://i/2.png', width: 1290, height: 2796 }, 'https://i/3.png'] },
    screenshotURLs: ['https://i/1.png', 'https://i/2.png', 'https://i/3.png'],
  });
  assert.deepEqual(cleanScreenshots({
    screenshots: { iphone: ['https://i/1.png'], ipad: ['https://i/no-size.png', { imageURL: 'https://i/pad.png', width: 2048, height: 2732 }] },
    screenshotURLs: ['https://i/old.png'],
  }), {
    screenshots: { iphone: ['https://i/1.png'], ipad: [{ imageURL: 'https://i/pad.png', width: 2048, height: 2732 }] },
    screenshotURLs: ['https://i/1.png'],
  }, 'an iPad screenshot without a size is left out: AltStore rejects the whole source for one');
  assert.deepEqual(cleanScreenshots({ screenshots: { ipad: ['https://i/no-size.png'] }, screenshotURLs: ['https://i/old.png'] }), { screenshotURLs: ['https://i/old.png'] });
  assert.deepEqual(cleanScreenshots({ screenshots: 'https://i/1.png' }), {});
  for (const entry of [{ screenshots: { ipad: [{ imageURL: 'https://i/p.png', width: 1, height: 2 }] } }, { screenshots: ['https://i/1.png'] }]) {
    assert.deepEqual(validateApp({ ...good, ...cleanScreenshots(entry) }), []);
  }
});

test('helpers', () => {
  assert.equal(cleanURL('https://x/a b.ipa'), 'https://x/a%20b.ipa');
  assert.equal(cleanURL('javascript:alert(1)'), null);
  assert.equal(saysTrollStoreOnly({ name: 'App', subtitle: 'No jailbreak required' }, 'https://x/a.ipa'), false);
  assert.equal(saysTrollStoreOnly({ name: 'App' }, 'https://x/App.tipa'), true);
});

// ---- The layout of the Facts Summary -----------------------------------------

const verified = { size: 128_000_000, bundleID: 'a.b', minOSVersion: '15.0', deviceFamilies: ['iphone', 'ipad'], extensions: [], libraries: ['YouPiP.dylib'] };
const fileListOnly = { size: 5_000_000, libraries: ['Tweak.dylib'], extensions: [], bundleID: null, minOSVersion: null, deviceFamilies: null, version: null, buildVersion: null };
const summaryOf = (facts, { entry = {}, ...options } = {}) => factsSummary({ facts, entry, jsonBundleID: 'a.b' }, { host: HOST, ...options });

const ID = '• Bundle ID: a.b';

test('a verified build: tweaks, bundle ID, the iOS line and the footer, with the App IDs when it has extensions', () => {
  assert.equal(summaryOf(verified), ['• Tweaks: YouPiP', ID, '• iOS 15.0 or later · iPhone, iPad', FOOTER].join('\n'));
  assert.equal(summaryOf({ ...verified, libraries: [], extensions: ['Widget'] }), [
    '• Tweaks: none (unmodified app)',
    ID,
    '• iOS 15.0 or later · iPhone, iPad · uses 2 App IDs',
    FOOTER,
  ].join('\n'));
});

test('the iOS line leaves out what is not known', () => {
  assert.match(summaryOf({ ...verified, minOSVersion: null }, { entry: { minOSVersion: '12.0' } }), /^• iPhone, iPad$/m);
  assert.match(summaryOf({ ...verified, deviceFamilies: [] }), /^• iOS 15\.0 or later$/m);
  assert.equal(summaryOf(fileListOnly), ['• Tweaks: Tweak', PARTLY].join('\n'));
  // With neither iOS nor devices known, the App IDs have the line to themselves.
  assert.equal(summaryOf({ ...fileListOnly, extensions: ['Share'] }), ['• Tweaks: Tweak', '• Uses 2 App IDs', PARTLY].join('\n'));
});

test('warnings come first: damaged zip, TrollStore only, not made for iPhone, changed bundle ID', () => {
  const facts = { ...verified, deviceFamilies: ['ipad'], damaged: 'the file list starts late' };
  assert.equal(summaryOf(facts, { trollStoreOnly: true, changedBundleID: true }), [
    '⚠ Damaged zip: the file list starts late. It may not install.',
    '⚠ Source says: TrollStore/Jailbreak only',
    '⚠ Not made for iPhone',
    CHANGED_ID,
    '• Tweaks: YouPiP',
    ID,
    '• iOS 15.0 or later · iPad',
    FOOTER,
  ].join('\n'));
});

test('a damaged zip read only as far as its file list says so, and takes the iOS line from the Source', () => {
  const facts = { ...fileListOnly, damaged: "Info.plist is not where the zip's file list says" };
  assert.equal(summaryOf(facts, { entry: { minOSVersion: '16.0' } }), [
    "⚠ Damaged zip: Info.plist is not where the zip's file list says. It may not install.",
    '• Tweaks: Tweak',
    '• iOS 16.0 or later (Source says)',
    PARTLY,
  ].join('\n'));
});

test('an unchecked IPA keeps its warning on top and is partly verified, not damaged', () => {
  const facts = { ...fileListOnly, libraries: [], extensions: ['Share'], unchecked: 'Info.plist is packed with LZMA, which is not read here' };
  assert.equal(summaryOf(facts, { entry: { versions: [{ minOSVersion: '15.0' }] } }), [
    '⚠ Unchecked: Info.plist is packed with LZMA, which is not read here; details marked "Source says" are not from the IPA',
    '• Tweaks: none (unmodified app)',
    '• iOS 15.0 or later (Source says) · uses 2 App IDs',
    PARTLY,
  ].join('\n'));
});

test('unverified and unreadable builds show the warnings and the iOS line only, with no footer', () => {
  const entry = { minOSVersion: '14.0', size: 5_000_000 };
  assert.equal(summaryOf(null, { entry }), '⚠ Not yet verified; details below are the Source\'s\n• iOS 14.0 or later');
  assert.equal(
    summaryOf(null, { entry, record: { status: 'unreadable', reason: 'Not a zip' }, trollStoreOnly: true, changedBundleID: true }),
    ['⚠ Could not be verified (Not a zip; rechecked weekly); details below are the Source\'s', '⚠ Source says: TrollStore/Jailbreak only', CHANGED_ID, '• iOS 14.0 or later'].join('\n'),
  );
  assert.equal(summaryOf(null), '⚠ Not yet verified; details below are the Source\'s');
});

test('an app takes the Entry\'s tint unless it is black, else the icon\'s, else black', () => {
  const tinted = (tintColor, iconTint) => {
    const entry = { name: 'A', bundleIdentifier: 'a.b', version: '1.0', versionDate: '2026-12-10', downloadURL: 'https://d/a.ipa', developerName: 'D', iconURL: 'https://i/x.png', tintColor };
    const facts = new Map([[entry.downloadURL, { status: 'ok', bundleID: 'a.b', version: '1.0', buildVersion: '1.0', libraries: [], extensions: [] }]]);
    const grouped = groupVariants('apptesters', [entry], { facts, registry: emptyRegistry(), config });
    const asked = [];
    const appTint = (...pair) => (asked.push(pair.join('|')), iconTint);
    const { file } = buildSourceFile(sources.bySlug.get('apptesters'), grouped, { config, facts, appTint });
    assert.ok(asked.every((key) => key === 'a.b|none|noext'));
    return file.apps[0].tintColor;
  };
  assert.equal(tinted('#ff8800', 'dc141e'), 'ff8800');
  assert.equal(tinted('000000', 'dc141e'), 'dc141e');
  assert.equal(tinted('#000', 'dc141e'), 'dc141e');
  assert.equal(tinted(undefined, 'dc141e'), 'dc141e');
  assert.equal(tinted('blue', 'dc141e'), 'dc141e');
  assert.equal(tinted('000000', null), '000000');
  assert.equal(tinted(undefined, null), '000000');
});

// ---- The Source's description and tint ---------------------------------------

const emptySource = (source, options = {}) => buildSourceFile({ slug: 'x', match: [], ...source }, { apps: [] }, { config, facts: new Map(), ...options }).file;
const ENDING = 'builds checked from their IPAs and unchecked ones marked. Updated daily by example.github.io from Alan’s Gigantic Repo and feeds.';

test('the description says what a Telegram Source is, how many apps it has and where they come from', () => {
  const { file, stats } = build('ipavault');
  assert.ok(stats.apps > 1);
  assert.equal(file.description, `Apps from @ipavault, a Telegram channel: ${stats.apps} apps, ${ENDING}`);
});

test('a Developer Source is described as a developer’s own releases', () => {
  const file = emptySource({ name: 'osy (utmapp)', kind: 'developer' });
  assert.equal(file.description, `Apps from osy (utmapp), a developer’s own releases: 0 apps, ${ENDING}`);
});

test('each kind of Source has its own words', () => {
  for (const [kind, words] of [['repository', 'a repository'], ['website', 'a website'], ['mixed', 'mixed Sources']]) {
    assert.ok(emptySource({ name: 'N', kind }).description.startsWith(`Apps from N, ${words}: 0 apps,`), kind);
  }
});

test('the Source’s tint is its icon’s, and left out without one', () => {
  const source = { name: 'N', kind: 'telegram' };
  assert.equal(emptySource(source, { iconTint: '2f6fde' }).tintColor, '2f6fde');
  assert.equal('tintColor' in emptySource(source), false);
  assert.equal('tintColor' in emptySource(source, { iconTint: null }), false);
  // sources.json's own iconURL is shown instead of ours, so our icon's colour is not used for it.
  assert.equal('tintColor' in emptySource({ ...source, iconURL: 'https://example.com/i.png' }, { iconTint: '2f6fde' }), false);
});

test('a Source File’s description and tint are validated', () => {
  assert.deepEqual(validateSourceFile({ description: 'd' }), []);
  assert.deepEqual(validateSourceFile({ description: 'd', tintColor: '0f8a7e' }), []);
  assert.deepEqual(validateSourceFile({ description: ' ' }), ['missing description']);
  assert.deepEqual(validateSourceFile({ description: 'd', tintColor: '#0f8a7e' }), ['bad tintColor']);
  assert.deepEqual(validateSourceFile({ description: 'd', tintColor: 'ff0f8a7e' }), ['bad tintColor']);
});

// ---- category (.scratch/source-categories) ----------------------------------

const categoryApps = (builds, { genres } = {}) => {
  const source = sources.bySlug.get('ipavault');
  const entries = builds.map(({ name, category }, n) => ({ name, category, bundleIdentifier: `c.${name}`, version: '1', versionDate: `2026-01-0${n + 1}`, downloadURL: `https://c/${n}.ipa`, iconURL: 'https://i/x.png' }));
  const read = new Map(builds.map(({ name, appStore }, n) => ok(`https://c/${n}.ipa`, { bundleID: `c.${name}`, version: '1', buildVersion: String(n), appStore })));
  const grouped = groupVariants('ipavault', entries, { facts: read, registry: emptyRegistry(), config });
  const built = buildSourceFile(source, grouped, { config, facts: read, genres });
  return { ...built, categories: Object.fromEntries(built.file.apps.map((app) => [app.name, app.category])) };
};

test('category: the Variant\'s own genre, else the App\'s, else the Entry\'s, else none', () => {
  const genres = new Map([['c.own', { genreId: 6014 }], ['c.app', { genreId: 6005 }]]);
  const { categories, file, unknownCategories } = categoryApps([
    { name: 'own', appStore: { genreId: 6008 }, category: 'games' },
    { name: 'app', appStore: null, category: 'games' },
    { name: 'entry', category: 'Game' },
    { name: 'v1', appStore: { genreId: null, genre: null } },
    { name: 'unknown', category: 'Tweaked' },
    { name: 'again', category: ' tweaked ' },
  ], { genres });
  assert.deepEqual(categories, { own: 'photo-video', app: 'social', entry: 'games', v1: undefined, unknown: undefined, again: undefined });
  assert.ok(!('category' in file.apps.find((app) => app.name === 'v1')));
  assert.deepEqual(unknownCategories, ['tweaked', 'tweaked']);
});

test('category: an unknown Entry value is not counted when a genre decides', () => {
  assert.deepEqual(categoryApps([{ name: 'own', appStore: { genreId: 6014 }, category: 'Tweaked' }]).unknownCategories, []);
});

test('category: an older build of the Variant supplies the genre the newest lacks', () => {
  const source = sources.bySlug.get('ipavault');
  const entries = [1, 2].map((n) => ({ name: 'Two', bundleIdentifier: 'c.two', version: String(n), versionDate: `2026-01-0${n}`, downloadURL: `https://c/two${n}.ipa`, iconURL: 'https://i/x.png' }));
  const read = new Map([1, 2].map((n) => ok(`https://c/two${n}.ipa`, { bundleID: 'c.two', version: String(n), appStore: n === 1 ? { genreId: 6026 } : null })));
  const grouped = groupVariants('ipavault', entries, { facts: read, registry: emptyRegistry(), config });
  const { file } = buildSourceFile(source, grouped, { config, facts: read, genres: new Map([['c.two', { genreId: 6014 }]]) });
  assert.equal(file.apps[0].category, 'developer');
});

test('validateApp rejects a category that is not one of the eight', () => {
  const app = build('ipavault').file.apps[0];
  assert.deepEqual(validateApp({ ...app, category: 'photo-video' }), []);
  for (const category of ['Photo & Video', 'Games', 6014, '', null]) assert.deepEqual(validateApp({ ...app, category }), ['bad category'], String(category));
});

// The App Store's screenshots, for an Entry without its own.

const YOUTUBE = 'com.google.ios.youtube';
const shot = (n) => `https://is1-ssl.mzstatic.com/image/thumb/${n}/392x696bb.png`;
const youtubeOf = (file) => file.apps.find((app) => app.bundleIdentifier === YOUTUBE);
const withScreenshots = (screenshots) => bySlug.get('ipavault').map((entry) => ({ ...entry, screenshots }));

test('an Entry without screenshots gets the App Store record\'s iPhone ones, by the IPA\'s bundle ID', () => {
  const { file, dropped } = build('ipavault', { storeScreenshots: new Map([[YOUTUBE, [shot(1), shot(2)]]]) });
  const youtube = youtubeOf(file);
  assert.deepEqual(youtube.screenshots, { iphone: [shot(1), shot(2)] });
  assert.deepEqual(youtube.screenshotURLs, [shot(1), shot(2)]);
  assert.deepEqual(validateApp(youtube), []);
  assert.deepEqual(dropped, build('ipavault').dropped);
});

test('an Entry\'s own screenshots win over the App Store\'s', () => {
  const { file } = build('ipavault', { entries: withScreenshots(['https://i/own.png']), storeScreenshots: new Map([[YOUTUBE, [shot(1)]]]) });
  assert.deepEqual(youtubeOf(file).screenshots, { iphone: ['https://i/own.png'] });
  assert.deepEqual(youtubeOf(file).screenshotURLs, ['https://i/own.png']);
});

test('an unverified app gets no screenshots, even when the JSON\'s bundle ID has a record', () => {
  const entries = bySlug.get('ipavault');
  const storeScreenshots = new Map(entries.map((entry) => [entry.bundleIdentifier, [shot(1)]]));
  const source = sources.bySlug.get('ipavault');
  const grouped = groupVariants('ipavault', entries, { facts: new Map(), registry: emptyRegistry(), config });
  const { file } = buildSourceFile(source, grouped, { config, facts: new Map(), storeScreenshots, iconURL: null });
  assert.ok(file.apps.length > 0);
  for (const app of file.apps) assert.ok(!('screenshots' in app) && !('screenshotURLs' in app), app.name);
});

test('a record\'s bad URLs are dropped, and at most 10 are written', () => {
  const urls = ['javascript:alert(1)', 'nope', 7, null, { imageURL: shot(99) }, ...Array.from({ length: 12 }, (_, i) => shot(i))];
  const { file } = build('ipavault', { storeScreenshots: new Map([[YOUTUBE, urls]]) });
  const expected = Array.from({ length: 10 }, (_, i) => shot(i));
  assert.deepEqual(youtubeOf(file).screenshots, { iphone: expected });
  assert.deepEqual(youtubeOf(file).screenshotURLs, expected);
  for (const bad of ['nope', ['javascript:alert(1)'], []]) {
    const app = youtubeOf(build('ipavault', { storeScreenshots: new Map([[YOUTUBE, bad]]) }).file);
    assert.ok(!('screenshots' in app) && !('screenshotURLs' in app));
  }
});

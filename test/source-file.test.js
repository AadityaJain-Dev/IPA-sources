import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { cleanAggregate } from '../src/aggregate.js';
import { loadSources, classifyEntries } from '../src/sources.js';
import { emptyRegistry, groupVariants } from '../src/variants.js';
import { buildSourceFile, validateApp, factsSummary, saysTrollStoreOnly, formatSize, cleanURL } from '../src/source-file.js';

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

function build(slug) {
  const source = sources.bySlug.get(slug);
  const grouped = groupVariants(slug, bySlug.get(slug), { facts, registry: emptyRegistry(), config });
  return buildSourceFile(source, grouped, { config, facts, iconURL: `${config.baseURL}/icons/${slug}.jpg` });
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

test('the Facts Summary leads every description', () => {
  const { file } = build('ipavault');
  const youtube = file.apps.find((app) => app.bundleIdentifier === 'com.google.ios.youtube');
  assert.equal(youtube.localizedDescription, [
    '✔ Verified from the IPA',
    '• Tweaks: YTLite',
    '• Extensions: 4 (A, B, C…)',
    '• Devices: iPhone, iPad · Minimum iOS 15.0',
    '• Installs as: com.google.ios.youtube',
    '• Size: 128 MB',
    '──────────',
    'A test app.',
  ].join('\n'));
  assert.equal(youtube.versions[0].localizedDescription, youtube.localizedDescription);
  assert.ok(!file.apps.some((app) => /discord\.gg/.test(JSON.stringify(app))), 'promo stripped');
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
    'has marketplaceID': { marketplaceID: 'x' },
    'repeated version': { versions: [good.versions[0], good.versions[0]] },
  };
  for (const [problem, change] of Object.entries(cases)) {
    assert.ok(validateApp({ ...good, ...change }).some((p) => p.startsWith(problem)), problem);
  }
});

test('helpers', () => {
  assert.equal(formatSize(2147483647), null, 'the INT32_MAX placeholder is not a size');
  assert.equal(formatSize(1_500_000_000), '1.5 GB');
  assert.equal(cleanURL('https://x/a b.ipa'), 'https://x/a%20b.ipa');
  assert.equal(cleanURL('javascript:alert(1)'), null);
  assert.equal(saysTrollStoreOnly({ name: 'App', subtitle: 'No jailbreak required' }, 'https://x/a.ipa'), false);
  assert.equal(saysTrollStoreOnly({ name: 'App' }, 'https://x/App.tipa'), true);
  const unreadable = factsSummary({ facts: null, entry: { size: 5_000_000 }, jsonBundleID: 'a.b' }, { record: { status: 'unreadable', reason: 'Not a zip' } });
  assert.equal(unreadable, '⚠ Could not be verified (Not a zip; rechecked weekly); details below are the Source\'s\n• Bundle ID: a.b\n• Size: 5 MB');
});

test('a damaged zip read only as far as its file list says so, and falls back to the Source for the rest', () => {
  const facts = { size: 5_000_000, libraries: ['Tweak.dylib'], extensions: [], bundleID: null, minOSVersion: null, deviceFamilies: null, version: null, buildVersion: null, damaged: "Info.plist is not where the zip's file list says" };
  const summary = factsSummary({ facts, entry: { minOSVersion: '16.0' }, jsonBundleID: 'a.b' });
  assert.equal(summary, [
    '✔ Partly verified from the IPA (file list only)',
    "⚠ Damaged zip: Info.plist is not where the zip's file list says. It may not install.",
    '• Tweaks: Tweak',
    '• Extensions: none',
    '• Devices: unknown · Minimum iOS 16.0 (Source says)',
    '• Installs as: a.b (Source says)',
    '• Size: 5 MB',
  ].join('\n'));
});

test('an unchecked IPA says so, and is not called verified or damaged', () => {
  const facts = { size: 5_000_000, libraries: [], extensions: [], bundleID: null, minOSVersion: null, deviceFamilies: null, version: null, buildVersion: null, unchecked: 'Info.plist is packed with LZMA, which is not read here' };
  const summary = factsSummary({ facts, entry: { minOSVersion: '15.0' }, jsonBundleID: 'a.b' });
  assert.equal(summary.split('\n')[0], '⚠ Unchecked: Info.plist is packed with LZMA, which is not read here; details marked "Source says" are not from the IPA');
  assert.doesNotMatch(summary, /Verified|Damaged/);
  assert.match(summary, /Installs as: a\.b \(Source says\)/);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  emptyRegistry, loadRegistry, saveRegistry, groupVariants, fingerprintOf, variantSuffix, normalizeText,
  orderBuilds, resolveEntry, validateOverrides, VariantsError,
} from '../src/variants.js';

const config = { ignoredLibraries: ['libsubstrate', 'zxpluginsinject'], makers: ['nowesr1', 'ipavault', 'spy-g'] };

let counter = 0;
/** An Entry plus, when `facts` is given, an ok facts record for its URL. */
function build({ name, bundleID = 'com.google.ios.youtube', date = '2026-12-01', version = '1.0', libraries = null, extensions = [], realID = null }) {
  counter += 1;
  const url = `https://h.example/${counter}.ipa`;
  const entry = { name, bundleIdentifier: bundleID, version, versionDate: date, downloadURL: url };
  const record = libraries === null ? null : { url, status: 'ok', bundleID: realID ?? bundleID, version, buildVersion: version, libraries, extensions };
  return { entry, record };
}

function run(builds, { registry = emptyRegistry(), overrides = [], slug = 'src', cfg = config } = {}) {
  const facts = new Map(builds.filter((b) => b.record).map((b) => [b.record.url, b.record]));
  return { registry, ...groupVariants(slug, builds.map((b) => b.entry), { facts, registry, config: cfg, overrides }) };
}

const ids = (result) => result.apps.flatMap((app) => app.variants.map((v) => v.id)).sort();

test('an App with one Variant keeps the real bundle ID', () => {
  const result = run([build({ name: 'Ketoapp', bundleID: 'com.lappir.keto', libraries: [] }), build({ name: 'Ketoapp', bundleID: 'com.lappir.keto', version: '2', libraries: [] })]);
  assert.deepEqual(ids(result), ['com.lappir.keto']);
  assert.equal(result.apps[0].variants[0].builds.length, 2);
  assert.equal(result.registry.sources.src['com.lappir.keto'].keeper, 'none|noext');
});

test('several tweaks of one App become several Variants; the biggest keeps the real ID', () => {
  const result = run([
    build({ name: 'YTKACE (1.2.2)', date: '2026-12-14', libraries: ['YTKACE.dylib'], extensions: ['Widget'] }),
    build({ name: 'YTKACE (1.2.1)', date: '2026-12-01', version: '0.9', libraries: ['YTKACE.dylib'], extensions: ['Widget'] }),
    build({ name: 'uYouEnhanced (3.0.6)', date: '2026-12-20', libraries: ['uYouEnhanced.dylib', 'libsubstrate.dylib'], extensions: ['Widget'] }),
    build({ name: 'YouTube (YTPlus 6.0.3)', date: '2026-12-21', libraries: ['YTLite.dylib'], extensions: [] }),
  ]);
  assert.deepEqual(ids(result), ['com.google.ios.youtube', 'com.google.ios.youtube.uyouenhanced', 'com.google.ios.youtube.ytplus']);
  const keeper = result.apps[0].variants.find((v) => v.keepsRealID);
  assert.equal(keeper.key, 'ytkace|ext');
  assert.equal(result.newVariants.length, 2);
  assert.deepEqual(result.apps[0].variants.map((v) => v.id)[0], 'com.google.ios.youtube.ytplus', 'Variants are ordered newest first');
});

test('a "No Plugins" build hidden behind the same name splits into its own Variant', () => {
  const result = run([
    build({ name: 'Spotify', bundleID: 'com.spotify.client', date: '2026-12-20', libraries: ['EeveeSpotify.dylib'], extensions: ['Widget'] }),
    build({ name: 'Spotify', bundleID: 'com.spotify.client', date: '2026-12-19', version: '0.1', libraries: ['EeveeSpotify.dylib'], extensions: ['Widget'] }),
    build({ name: 'Spotify', bundleID: 'com.spotify.client', date: '2026-12-18', libraries: ['EeveeSpotify.dylib'], extensions: [] }),
  ]);
  const variants = result.apps[0].variants;
  assert.equal(variants.length, 2);
  assert.deepEqual(ids(result), ['com.spotify.client', 'com.spotify.client.eeveespotify']);
});

test('builds of one tweak for older iOS merge as versions of one Variant', () => {
  const result = run([
    build({ name: 'YTKACE 1.2.2', version: '21.50.4', libraries: ['YTKACE.dylib'] }),
    build({ name: 'YTKACE 1.2.2 iOS 15+', version: '19.0.1', libraries: ['YTKACE.dylib'] }),
  ]);
  assert.equal(result.apps[0].variants.length, 1);
  assert.equal(result.apps[0].variants[0].builds.length, 2);
});

test('pinned IDs stay stable across runs, and a later Variant never takes the real ID', () => {
  const registry = emptyRegistry();
  const first = run([build({ name: 'InstaRocket', bundleID: 'com.burbn.instagram', libraries: ['InstaRocket.dylib'] })], { registry });
  assert.deepEqual(ids(first), ['com.burbn.instagram']);
  // Next day a bigger, different tweak appears.
  const second = run([
    build({ name: 'InstaRocket', bundleID: 'com.burbn.instagram', libraries: ['InstaRocket.dylib'] }),
    build({ name: 'Rocket Cracked nowesr1', bundleID: 'com.burbn.instagram', libraries: ['RocketCracked.dylib'] }),
    build({ name: 'Rocket Cracked nowesr1', bundleID: 'com.burbn.instagram', version: '2', libraries: ['RocketCracked.dylib'] }),
  ], { registry });
  const byKey = Object.fromEntries(second.apps[0].variants.map((v) => [v.key, v.id]));
  assert.equal(byKey['instarocket|noext'], 'com.burbn.instagram');
  assert.equal(byKey['rocketcracked|noext'], 'com.burbn.instagram.rocket-cracked-nowesr1');
  // And it survives a round trip through the file.
  const path = join(mkdtempSync(join(tmpdir(), 'variants-')), 'variants.json');
  saveRegistry(path, registry);
  const third = run([build({ name: 'Renamed Totally', bundleID: 'com.burbn.instagram', libraries: ['RocketCracked.dylib'] })], { registry: loadRegistry(path) });
  assert.deepEqual(ids(third), ['com.burbn.instagram.rocket-cracked-nowesr1']);
});

test('when the ignore list grows, Variants carry their IDs over through their Entries', () => {
  const registry = emptyRegistry();
  const builds = [
    build({ name: 'Keeper', libraries: ['Main.dylib'] }),
    build({ name: 'Keeper', version: '2', libraries: ['Main.dylib'] }),
    build({ name: 'Other Tweak', libraries: ['Other.dylib', 'NewHelper.dylib'] }),
  ];
  const before = run(builds, { registry });
  const otherID = before.apps[0].variants.find((v) => v.key === 'newhelper+other|noext').id;
  const after = run(builds, { registry, cfg: { ...config, ignoredLibraries: [...config.ignoredLibraries, 'newhelper'] } });
  const carried = after.apps[0].variants.find((v) => v.key === 'other|noext');
  assert.equal(carried.id, otherID);
  assert.equal(after.newVariants.length, 0);
  assert.equal(registry.sources.src['com.google.ios.youtube'].variants['newhelper+other|noext'], undefined);
});

test('unverified Entries group by exact name with provisional IDs that are not pinned', () => {
  const registry = emptyRegistry();
  const result = run([
    build({ name: 'YTKACE (1.2.2)', libraries: ['YTKACE.dylib'] }),
    build({ name: 'Cercube 5' }),
    build({ name: 'Cercube 5', version: '2' }),
  ], { registry });
  const provisional = result.apps[0].variants.find((v) => !v.verified);
  assert.equal(provisional.pinned, false);
  assert.equal(provisional.id, 'com.google.ios.youtube.cercube');
  assert.equal(provisional.builds.length, 2);
  assert.deepEqual(Object.keys(registry.sources.src['com.google.ios.youtube'].variants), ['ytkace|noext']);
});

test('before anything is verified, the biggest name group borrows the real ID', () => {
  const result = run([build({ name: 'A' }), build({ name: 'A', version: '2' }), build({ name: 'B' })]);
  assert.deepEqual(result.apps[0].variants.map((v) => [v.key, v.id]).sort(), [['name:A', 'com.google.ios.youtube'], ['name:B', 'com.google.ios.youtube.b']]);
});

test('the IPA\'s bundle ID wins over the JSON when grouping into Apps', () => {
  const result = run([build({ name: 'X', bundleID: 'com.wrong.json', realID: 'com.real.app', libraries: [] })]);
  assert.equal(result.apps[0].bundleID, 'com.real.app');
});

test('ID clashes inside a Source get -2', () => {
  const result = run([
    build({ name: 'Main', libraries: ['Main.dylib'] }),
    build({ name: 'Main', version: '2', libraries: ['Main.dylib'] }),
    build({ name: 'Tweak 1.0', libraries: ['A.dylib'] }),
    build({ name: 'Tweak 2.0', libraries: ['B.dylib'] }),
  ]);
  assert.deepEqual(ids(result), ['com.google.ios.youtube', 'com.google.ios.youtube.tweak', 'com.google.ios.youtube.tweak-2']);
});

test('overrides can merge Fingerprints or split Entries out', () => {
  const a = build({ name: 'Tweak', libraries: ['A.dylib'] });
  const b = build({ name: 'Tweak renamed', libraries: ['B.dylib'] });
  const merged = run([a, b], { overrides: validateOverrides([{ source: 'src', bundleID: 'com.google.ios.youtube', merge: ['a|noext', 'b|noext'] }]) });
  assert.equal(merged.apps[0].variants.length, 1);
  const split = run([a, b], { overrides: validateOverrides([{ source: 'src', split: [b.entry.downloadURL], as: 'Lite build' }]) });
  assert.deepEqual(split.apps[0].variants.map((v) => v.key).sort(), ['a|noext', 'split:lite-build']);
  assert.throws(() => validateOverrides([{ source: 'src' }]), VariantsError);
  assert.throws(() => validateOverrides([{ source: 'src', merge: ['x'] }]), VariantsError);
});

test('newest first, and a repeated version+buildVersion keeps only the newest', () => {
  const facts = new Map();
  const builds = [
    { versionDate: '2026-12-14', version: '25.4.5', name: 'Fitia' },
    { versionDate: '2026-12-17', version: '25.5', name: 'Fitia' },
    { versionDate: '2026-12-16', version: '25.5', name: 'Fitia' },
  ].map((e, i) => resolveEntry({ ...e, downloadURL: `https://x/${i}` }, facts, i));
  const { builds: kept, duplicates } = orderBuilds(builds);
  assert.deepEqual(kept.map((b) => b.date), ['2026-12-17', '2026-12-14']);
  assert.deepEqual(duplicates.map((b) => b.date), ['2026-12-16']);
});

test('Fingerprints leave out helper libraries, digits and case', () => {
  assert.deepEqual(fingerprintOf({ libraries: ['YTKACE.dylib', 'libsubstrate.dylib', 'uYou2.dylib', 'ZXPluginsInject.dylib'], extensions: ['a'] }, config.ignoredLibraries), {
    key: 'uyou+ytkace|ext', libraries: ['uyou', 'ytkace'], hasExtensions: true,
  });
});

test('normalization examples', () => {
  assert.equal(normalizeText('Café Crème v9.51.1 (beta 24) build 10 iOS 15+'), 'cafe-creme');
  assert.equal(normalizeText('LocSim_1.4.1k_TS'), 'locsim-ts');
  assert.equal(variantSuffix({ name: 'YouTube (YTPlus 6.0.3)', realBundleID: 'com.google.ios.youtube' }), 'ytplus');
  assert.equal(variantSuffix({ name: 'Instagram Rocket nowesr1', realBundleID: 'com.burbn.instagram', makers: config.makers }), 'rocket-nowesr1');
  assert.equal(variantSuffix({ name: 'Instagram Rocket', realBundleID: 'com.burbn.instagram', makers: config.makers, fingerprint: { libraries: ['rocketnowesr'], hasExtensions: false } }), 'rocket', 'digits are gone from library names, so no match');
  assert.equal(variantSuffix({ name: 'Spotify', realBundleID: 'com.spotify.client', fingerprint: { libraries: [], hasExtensions: false } }), 'no-extensions');
  assert.equal(variantSuffix({ name: 'IPAVault Spotify ipavault', realBundleID: 'com.spotify.client', makers: config.makers }), 'ipavault', 'maker not repeated');
  assert.equal(variantSuffix({ name: '1.0', realBundleID: 'a.b' }), 'variant');
  assert.equal(variantSuffix({ name: 'x'.repeat(60), realBundleID: 'a.b' }).length, 40);
});

test('a build whose Info.plist was not read is not verified, so no Variant ID is pinned from it', () => {
  const url = 'https://example.com/a.ipa';
  const entry = { name: 'App', bundleIdentifier: 'a.b', version: '1.0', versionDate: '2026-12-01', downloadURL: url };
  const partial = { url, status: 'ok', size: 1, libraries: [], extensions: [], bundleID: null, minOSVersion: null, deviceFamilies: null, version: null, buildVersion: null, unchecked: 'x' };
  const build = resolveEntry(entry, new Map([[url, partial]]));
  assert.equal(build.verified, false);
  assert.equal(build.bundleID, 'a.b');
  assert.equal(resolveEntry(entry, new Map([[url, { ...partial, bundleID: 'a.b', unchecked: undefined }]])).verified, true);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeFileList, infoPlistFacts, normalizeLibraryName, IpaContentsError } from '../src/ipa-contents.js';
import { dos } from './helpers/zip-builder.js';

const tweakedYouTube = [
  'Payload/',
  'Payload/YouTube.app/',
  'Payload/YouTube.app/Info.plist',
  'Payload/YouTube.app/YouTube',
  'Payload/YouTube.app/YTKACE.dylib',
  'Payload/YouTube.app/Frameworks/libcolorpicker.dylib',
  'Payload/YouTube.app/Frameworks/libswiftCore.dylib',
  'Payload/YouTube.app/Frameworks/Alderis.framework/Alderis',
  'Payload/YouTube.app/PlugIns/NotificationContentExtension.appex/Info.plist',
  'Payload/YouTube.app/PlugIns/NotificationContentExtension.appex/NotificationContentExtension',
  'Payload/YouTube.app/Extensions/OpenInYTKACE.appex/',
  'Payload/YouTube.app/Watch/YouTubeWatch.app/Info.plist',
  'Payload/YouTube.app/Watch/YouTubeWatch.app/Frameworks/libwatch.dylib',
  'Payload/YouTube.app/Bundle.bundle/inner.dylib',
  '__MACOSX/Payload/YouTube.app/._Info.plist',
];

test('derives the app folder, extensions and injected libraries from a file list', () => {
  const result = describeFileList(tweakedYouTube.map((name) => ({ name })));
  assert.equal(result.appFolder, 'Payload/YouTube.app/');
  assert.deepEqual(result.infoPlist, { name: 'Payload/YouTube.app/Info.plist' });
  assert.deepEqual(result.extensions, ['NotificationContentExtension', 'OpenInYTKACE']);
  assert.deepEqual(result.libraries, ['YTKACE.dylib', 'libcolorpicker.dylib']);
});

test('an untweaked app with no plugins has no libraries and no extensions', () => {
  const result = describeFileList(['Payload/Spotify.app/Info.plist', 'Payload/Spotify.app/Spotify']);
  assert.deepEqual(result.extensions, []);
  assert.deepEqual(result.libraries, []);
});

test('fails when there is no app Info.plist', () => {
  assert.throws(() => describeFileList(['Payload/Thing.app/Thing', 'readme.txt']), IpaContentsError);
  assert.throws(() => describeFileList(['Payload/A.app/Watch/B.app/Info.plist']), IpaContentsError);
});

test('takes the facts from an Info.plist', () => {
  assert.deepEqual(
    infoPlistFacts({
      CFBundleIdentifier: ' com.google.ios.youtube ',
      MinimumOSVersion: '15.0',
      UIDeviceFamily: [1, 2, 2],
      CFBundleShortVersionString: '21.50.4',
      CFBundleVersion: '21.50.4.1',
    }),
    {
      bundleID: 'com.google.ios.youtube',
      minOSVersion: '15.0',
      deviceFamilies: ['iphone', 'ipad'],
      version: '21.50.4',
      buildVersion: '21.50.4.1',
      displayName: null,
      executable: null,
      iconFiles: [],
      requiredCapabilities: [],
      permissions: [],
    },
  );
});

test('a missing UIDeviceFamily means iPhone; a single number is accepted', () => {
  assert.deepEqual(infoPlistFacts({ CFBundleIdentifier: 'a.b' }).deviceFamilies, ['iphone']);
  assert.deepEqual(infoPlistFacts({ CFBundleIdentifier: 'a.b', UIDeviceFamily: 3 }).deviceFamilies, ['appletv']);
  assert.equal(infoPlistFacts({ CFBundleIdentifier: 'a.b' }).minOSVersion, null);
});

test('rejects an Info.plist without a bundle ID', () => {
  assert.throws(() => infoPlistFacts({}), IpaContentsError);
  assert.throws(() => infoPlistFacts(['x']), IpaContentsError);
});

test('normalizes library names for the Fingerprint', () => {
  assert.equal(normalizeLibraryName('Payload/X.app/Frameworks/YTKACE.dylib'), 'ytkace');
  assert.equal(normalizeLibraryName('uYouPlus2.dylib'), 'uyouplus');
  assert.equal(normalizeLibraryName('libSubstrate.dylib'), 'libsubstrate');
  assert.equal(normalizeLibraryName('NXTikTok-1.0.dylib'), 'nxtiktok');
});

const APP = 'Payload/App.app/';

/** File list entries as the zip reader gives them, each with its own CRC32 and size. Paths are inside the app. */
const appFiles = (...paths) => [`${APP}Info.plist`, ...paths.map((path) => `${APP}${path}`)]
  .map((name, i) => ({ name, crc32: 1000 + i, uncompressedSize: 10 + i }));
const tweakPaths = (result) => result.tweakFiles.map((file) => file.path);

test('tweak files: every .dylib anywhere in the app, with its CRC32 and uncompressed size', () => {
  const entries = appFiles(
    'YTLite.dylib',
    'Frameworks/libcolorpicker.dylib',
    'Frameworks/libswiftCore.dylib',
    'Frameworks/CydiaSubstrate.framework/CydiaSubstrate.dylib',
    'PlugIns/Widget.appex/Deep/Injected.DYLIB',
    'Frameworks/libswift_Concurrency.dylib',
    'notes.dylib.txt',
  );
  entries.push({ name: 'Payload/Other.app/Stray.dylib', crc32: 1, uncompressedSize: 1 }, { name: 'iTunesArtwork.dylib', crc32: 1, uncompressedSize: 1 });
  const result = describeFileList(entries);
  assert.deepEqual(result.tweakFiles, [
    { path: 'Frameworks/CydiaSubstrate.framework/CydiaSubstrate.dylib', crc32: 1004, size: 14 },
    { path: 'Frameworks/libcolorpicker.dylib', crc32: 1002, size: 12 },
    { path: 'PlugIns/Widget.appex/Deep/Injected.DYLIB', crc32: 1005, size: 15 },
    { path: 'YTLite.dylib', crc32: 1001, size: 11 },
  ]);
  // The Fingerprint's libraries stay those of the two folders.
  assert.deepEqual(result.libraries, ['YTLite.dylib', 'libcolorpicker.dylib']);
});

test("tweak files: the Root.plist and English strings of a tweak's own bundle", () => {
  const result = describeFileList(appFiles(
    // Named after a tweak library, with strings and no Root.plist.
    'YTLite.dylib',
    'YTLite.bundle/en.lproj/Localizable.strings',
    'YTLite.bundle/Base.lproj/Settings.strings',
    'YTLite.bundle/de.lproj/Localizable.strings',
    'YTLite.bundle/en.lproj/Info.plist',
    'YTLite.bundle/Info.plist',
    'YTLite.bundle/icon.png',
    'YTLite.bundle/en.lproj/deeper/x.strings',
    // Holds a Root.plist: its own bundle whatever its name, anywhere in the app.
    'Library/Prefs/OtherPrefs.bundle/Root.plist',
    'Library/Prefs/OtherPrefs.bundle/en.lproj/Root.strings',
    'Library/Prefs/OtherPrefs.bundle/Panes/Child.plist',
    // The match on the name ignores case.
    'Frameworks/youpip.dylib',
    'YouPiP.bundle/en.lproj/Localizable.strings',
  ));
  assert.deepEqual(tweakPaths(result), [
    'Frameworks/youpip.dylib',
    'Library/Prefs/OtherPrefs.bundle/Root.plist',
    'Library/Prefs/OtherPrefs.bundle/en.lproj/Root.strings',
    'YTLite.bundle/Base.lproj/Settings.strings',
    'YTLite.bundle/en.lproj/Localizable.strings',
    'YTLite.dylib',
    'YouPiP.bundle/en.lproj/Localizable.strings',
  ]);
});

test('tweak files: never Settings.bundle, a framework bundle or a resource bundle', () => {
  const result = describeFileList(appFiles(
    'Settings.bundle/Root.plist',
    'Settings.bundle/en.lproj/Root.strings',
    'Settings.bundle/Child.bundle/Root.plist',
    'Settings.dylib',
    'Frameworks/Sdk.framework/Sdk.bundle/Root.plist',
    'Frameworks/Sdk.framework/YTLite.bundle/en.lproj/Localizable.strings',
    'Frameworks/Sdk.framework/en.lproj/Localizable.strings',
    'YTLite.dylib',
    'Resources.bundle/en.lproj/Localizable.strings',
    'Resources.bundle/config.plist',
    'en.lproj/Localizable.strings',
    'Root.plist',
  ));
  assert.deepEqual(tweakPaths(result), ['Settings.dylib', 'YTLite.dylib']);
});

test('tweak files: a path listed twice is kept once, as its first record, which readZipEntry reads', () => {
  const entries = appFiles('A.dylib', 'A.dylib', 'Folder.dylib/');
  assert.deepEqual(describeFileList(entries).tweakFiles, [{ path: 'A.dylib', crc32: 1001, size: 11 }]);
});

test('framework and bundle names', () => {
  const result = describeFileList(appFiles(
    'Frameworks/Alderis.framework/',
    'Frameworks/CydiaSubstrate.framework/CydiaSubstrate',
    'Frameworks/CydiaSubstrate.framework/Info.plist',
    'Frameworks/loose.dylib',
    'PlugIns/Widget.appex/Frameworks/Nested.framework/Nested',
    'YTLitePrefs.bundle/icon.png',
    'Settings.bundle/Root.plist',
    'Empty.bundle/',
    'Sub/Deeper.bundle/x',
    'file.bundle',
  ));
  assert.deepEqual(result.frameworks, ['Alderis', 'CydiaSubstrate']);
  assert.deepEqual(result.bundles, ['Empty', 'Settings', 'YTLitePrefs']);
});

test('an app with no frameworks, bundles or tweak files', () => {
  const result = describeFileList(appFiles('App', 'PlugIns/Widget.appex/Info.plist'));
  assert.deepEqual(result.frameworks, []);
  assert.deepEqual(result.bundles, []);
  assert.deepEqual(result.tweakFiles, []);
  assert.equal(result.hasITunesMetadata, false);
  assert.equal(result.packedAt, null);
});

test("iTunesMetadata.plist counts only at the zip's root", () => {
  assert.equal(describeFileList([...appFiles('App'), { name: 'iTunesMetadata.plist' }]).hasITunesMetadata, true);
  assert.equal(describeFileList(appFiles('iTunesMetadata.plist')).hasITunesMetadata, false);
});

test('file lists are untrusted: absurdly long names are left out and each list is capped', () => {
  const long = 'x'.repeat(2000);
  const many = Array.from({ length: 1500 }, (_, i) => String(i).padStart(4, '0'));
  const result = describeFileList(appFiles(
    `${long}.dylib`,
    `${long}.bundle/a`,
    `Frameworks/${long}.framework/a`,
    ...many.flatMap((n) => [`${n}.dylib`, `${n}.bundle/a`, `Frameworks/${n}.framework/a`]),
  ));
  for (const list of [result.frameworks, result.bundles, result.tweakFiles]) assert.equal(list.length, 1000);
});

test('packedAt is the newest file time in the zip, as local time with no zone', () => {
  const entries = [
    { name: `${APP}Info.plist`, ...dos(2024, 1, 2, 3, 4, 6) },
    { name: 'iTunesMetadata.plist', ...dos(2025, 12, 31, 23, 59, 58) },
    { name: `${APP}App`, ...dos(2025, 12, 31, 23, 59, 56) },
    { name: '__MACOSX/x', ...dos(1980, 1, 1) },
  ];
  assert.equal(describeFileList(entries).packedAt, '2025-12-31T23:59:58');
});

test('packedAt is null when every date is zero, 1980-01-01 or not a date', () => {
  const at = (stamp) => describeFileList([{ name: `${APP}Info.plist`, ...stamp }]).packedAt;
  assert.equal(at({ dosDate: 0, dosTime: 0 }), null);
  assert.equal(at(dos(1980, 1, 1, 12, 30)), null);
  assert.equal(at(dos(2025, 13, 1)), null);
  assert.equal(at(dos(2025, 2, 30)), null);
  assert.equal(at(dos(2025, 1, 1, 24)), null);
  assert.equal(at({ dosDate: 0xffff, dosTime: 0xffff }), null);
  assert.equal(at(dos(1980, 1, 2)), '1980-01-02T00:00:00');
});

test('takes the display name, program, icons, capabilities and permission key names from an Info.plist', () => {
  const facts = infoPlistFacts({
    CFBundleIdentifier: 'a.b',
    CFBundleDisplayName: ' YouTube ',
    CFBundleName: 'YT',
    CFBundleExecutable: 'YouTube',
    CFBundleIcons: { CFBundlePrimaryIcon: { CFBundleIconFiles: ['AppIcon60x60', 'AppIcon76x76'] } },
    UIRequiredDeviceCapabilities: ['metal', 'arm64'],
    NSCameraUsageDescription: 'We record videos.',
    NSAppleMusicUsageDescription: '',
    NSAppTransportSecurity: {},
    CustomUsageDescription: 'not Apple',
  });
  assert.equal(facts.displayName, 'YouTube');
  assert.equal(facts.executable, 'YouTube');
  assert.deepEqual(facts.iconFiles, ['AppIcon60x60', 'AppIcon76x76']);
  assert.deepEqual(facts.requiredCapabilities, ['metal', 'arm64']);
  assert.deepEqual(facts.permissions, ['NSAppleMusicUsageDescription', 'NSCameraUsageDescription']);
});

test('the display name falls back to CFBundleName, and the icons to the older keys', () => {
  assert.equal(infoPlistFacts({ CFBundleIdentifier: 'a.b', CFBundleName: 'Name' }).displayName, 'Name');
  assert.equal(infoPlistFacts({ CFBundleIdentifier: 'a.b', CFBundleDisplayName: '  ', CFBundleName: 'Name' }).displayName, 'Name');
  const icons = (plist) => infoPlistFacts({ CFBundleIdentifier: 'a.b', ...plist }).iconFiles;
  assert.deepEqual(icons({ CFBundleIconFiles: ['Icon.png', 'Icon@2x.png'] }), ['Icon.png', 'Icon@2x.png']);
  assert.deepEqual(icons({ CFBundleIconFile: 'Icon.png' }), ['Icon.png']);
  assert.deepEqual(icons({ CFBundleIcons: {}, CFBundleIconFiles: ['Old'] }), ['Old']);
});

test('capabilities written as a dictionary keep only the required ones', () => {
  const facts = infoPlistFacts({ CFBundleIdentifier: 'a.b', UIRequiredDeviceCapabilities: { metal: true, telephony: false, 'still-camera': 'yes', arm64: true } });
  assert.deepEqual(facts.requiredCapabilities, ['metal', 'arm64']);
});

test('odd plist value types give empty facts, never an error', () => {
  for (const odd of [7, true, null, Buffer.from('data'), [1, 2], {}]) {
    const facts = infoPlistFacts({
      CFBundleIdentifier: 'a.b',
      CFBundleDisplayName: odd,
      CFBundleExecutable: odd,
      CFBundleIcons: odd,
      CFBundleIconFiles: odd,
      UIRequiredDeviceCapabilities: odd,
    });
    assert.equal(facts.displayName, null, String(odd));
    assert.equal(facts.executable, null, String(odd));
    assert.deepEqual(facts.iconFiles, [], String(odd));
    assert.deepEqual(facts.requiredCapabilities, [], String(odd));
  }
  const text = infoPlistFacts({ CFBundleIdentifier: 'a.b', CFBundleIcons: 'x', CFBundleIconFiles: 'x', UIRequiredDeviceCapabilities: 'arm64' });
  assert.deepEqual([text.iconFiles, text.requiredCapabilities], [[], []]);
  const mixed = infoPlistFacts({ CFBundleIdentifier: 'a.b', CFBundleIcons: { CFBundlePrimaryIcon: { CFBundleIconFiles: ['Icon', 3, '', null, {}] } } });
  assert.deepEqual(mixed.iconFiles, ['Icon']);
});

test('plist strings and lists are capped: an Info.plist cannot fill the facts store', () => {
  const long = 'x'.repeat(300);
  const facts = infoPlistFacts({
    CFBundleIdentifier: 'a.b',
    CFBundleDisplayName: long,
    CFBundleName: 'Short',
    CFBundleExecutable: long,
    CFBundleIconFiles: [long, ...Array.from({ length: 500 }, (_, i) => `icon${i}`)],
    UIRequiredDeviceCapabilities: Array.from({ length: 500 }, (_, i) => `cap${i}`),
    ...Object.fromEntries(Array.from({ length: 500 }, (_, i) => [`NSThing${i}UsageDescription`, 'x'])),
    [`NS${long}UsageDescription`]: 'x',
  });
  assert.equal(facts.displayName, 'Short');
  assert.equal(facts.executable, null);
  for (const list of [facts.iconFiles, facts.requiredCapabilities, facts.permissions]) {
    assert.equal(list.length, 100);
    assert.ok(list.every((item) => item.length <= 256));
  }
});

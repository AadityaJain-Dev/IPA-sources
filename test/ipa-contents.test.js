import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeFileList, infoPlistFacts, normalizeLibraryName, IpaContentsError } from '../src/ipa-contents.js';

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

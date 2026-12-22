import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePlist, PlistError } from '../src/plist.js';
import { encodeBplist } from './helpers/bplist-builder.js';

const infoPlist = {
  CFBundleIdentifier: 'com.google.ios.youtube',
  CFBundleShortVersionString: '21.50.4',
  CFBundleVersion: '21.50.4',
  CFBundleDisplayName: 'YouTube ✨',
  MinimumOSVersion: '15.0',
  UIDeviceFamily: [1, 2],
  UIRequiresFullScreen: false,
  LSRequiresIPhoneOS: true,
  SomeReal: 1.5,
  BigNumber: 70000,
  Huge: 5000000000,
  Nested: { Deep: ['a', { b: 'c' }], Empty: [] },
  LongString: 'x'.repeat(40),
};

test('parses a binary plist with every supported type', () => {
  assert.deepEqual(parsePlist(encodeBplist(infoPlist)), infoPlist);
});

test('parses a binary plist with more than 255 objects (2-byte references)', () => {
  const big = Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`key${i}`, `value${i}`]));
  assert.deepEqual(parsePlist(encodeBplist(big)), big);
});

const xml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <!-- a comment -->
  <key>CFBundleIdentifier</key>
  <string>com.example.app</string>
  <key>CFBundleDisplayName</key>
  <string>Tom &amp; Jerry &lt;3 &#x2764; &#65;</string>
  <key>MinimumOSVersion</key>
  <string>16.0</string>
  <key>UIDeviceFamily</key>
  <array>
    <integer>1</integer>
    <integer>2</integer>
  </array>
  <key>Flag</key><true/>
  <key>Off</key><false/>
  <key>Ratio</key><real>0.25</real>
  <key>Empty</key><string/>
  <key>EmptyDict</key><dict/>
  <key>EmptyArray</key><array/>
  <key>Blob</key><data>
    aGVs
    bG8=
  </data>
  <key>When</key><date>2026-12-22T00:00:00Z</date>
</dict>
</plist>`;

test('parses an XML plist with entities, comments, empty elements, data and dates', () => {
  const value = parsePlist(Buffer.from(xml));
  assert.equal(value.CFBundleIdentifier, 'com.example.app');
  assert.equal(value.CFBundleDisplayName, 'Tom & Jerry <3 ❤ A');
  assert.deepEqual(value.UIDeviceFamily, [1, 2]);
  assert.equal(value.Flag, true);
  assert.equal(value.Off, false);
  assert.equal(value.Ratio, 0.25);
  assert.equal(value.Empty, '');
  assert.deepEqual(value.EmptyDict, {});
  assert.deepEqual(value.EmptyArray, []);
  assert.equal(value.Blob.toString(), 'hello');
  assert.equal(value.When, '2026-12-22T00:00:00Z');
});

test('accepts a UTF-8 byte-order mark before the XML', () => {
  const value = parsePlist(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(xml)]));
  assert.equal(value.MinimumOSVersion, '16.0');
});

test('rejects garbage and truncated binary plists', () => {
  assert.throws(() => parsePlist(Buffer.from('hello')), PlistError);
  assert.throws(() => parsePlist(encodeBplist(infoPlist).subarray(0, 40)), PlistError);
  assert.throws(() => parsePlist(Buffer.from('<plist><dict><key>a</key></dict></plist>')), PlistError);
});

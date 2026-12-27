import assert from 'node:assert/strict';
import { test } from 'node:test';

import { describeExtensions, extensionLabel } from '../src/extension-points.js';

const MAPPED = [
  ['com.apple.widgetkit-extension', 'Widget'],
  ['com.apple.widget-extension', 'Widget'],
  ['com.apple.share-services', 'Share'],
  ['com.apple.ui-services', 'Action'],
  ['com.apple.services', 'Action'],
  ['com.apple.usernotifications.service', 'Notification service'],
  ['com.apple.usernotifications.content-extension', 'Notification content'],
  ['com.apple.keyboard-service', 'Keyboard'],
  ['com.apple.Safari.web-extension', 'Safari extension'],
  ['com.apple.Safari.content-blocker', 'Content blocker'],
  ['com.apple.intents-service', 'Siri'],
  ['com.apple.intents-ui-service', 'Siri'],
  ['com.apple.appintents-extension', 'Siri'],
  ['com.apple.broadcast-services-upload', 'Screen broadcast'],
  ['com.apple.broadcast-services-setupui', 'Screen broadcast'],
  ['com.apple.message-payload-provider', 'iMessage'],
  ['com.apple.photo-editing', 'Photo editing'],
  ['com.apple.fileprovider-nonui', 'Files'],
  ['com.apple.fileprovider-ui', 'Files'],
  ['com.apple.fileprovider-actionsui', 'Files'],
  ['com.apple.quicklook.preview', 'Quick Look'],
  ['com.apple.quicklook.thumbnail', 'Quick Look'],
  ['com.apple.spotlight.index', 'Spotlight'],
  ['com.apple.authentication-services-credential-provider-ui', 'Password AutoFill'],
  ['com.apple.networkextension.packet-tunnel', 'VPN'],
  ['com.apple.networkextension.app-proxy', 'VPN'],
  ['com.apple.callkit.call-directory', 'Caller ID'],
  ['com.apple.identitylookup.message-filter', 'Message filter'],
  ['com.apple.securecapture', 'Lock Screen camera'],
  ['com.apple.ar.viewer', 'AR viewer'],
];

for (const [point, label] of MAPPED) {
  test(`${point} is ${label}`, () => {
    assert.equal(extensionLabel(point), label);
  });
}

test('an unknown point, or a value that is not a point at all, is Other', () => {
  for (const point of [
    'com.example.unheard-of',
    'com.apple.broadcast-services',
    'toString',
    '__proto__',
    '',
    undefined,
    null,
    7,
    ['com.apple.widgetkit-extension'],
  ]) {
    assert.equal(extensionLabel(point), 'Other', String(point));
  }
});

test('one of a kind is named alone, several are counted', () => {
  assert.equal(describeExtensions(['Widget']), 'Widget');
  assert.equal(describeExtensions(['Widget', 'Widget']), '2 widgets');
  assert.equal(describeExtensions(['Share', 'Share']), '2 Share extensions');
  assert.equal(describeExtensions(['Action', 'Action']), '2 Action extensions');
  assert.equal(describeExtensions(['Keyboard', 'Keyboard']), '2 keyboards');
  assert.equal(describeExtensions(['Safari extension', 'Safari extension']), '2 Safari extensions');
  assert.equal(describeExtensions(['Content blocker', 'Content blocker']), '2 content blockers');
  assert.equal(describeExtensions(['iMessage', 'iMessage']), '2 iMessage extensions');
  assert.equal(describeExtensions(['Other']), 'Other');
  assert.equal(describeExtensions(['Other', 'Other', 'Other']), '3 others');
});

test('a feature built from several extensions is named once, without a count', () => {
  assert.equal(describeExtensions(['Notification service', 'Notification content']), 'Notifications');
  assert.equal(describeExtensions(['Notification content']), 'Notifications');
  assert.equal(describeExtensions(['Siri', 'Siri']), 'Siri');
  assert.equal(describeExtensions(['Screen broadcast', 'Screen broadcast']), 'Screen broadcast');
  for (const label of ['Photo editing', 'Files', 'Quick Look', 'Spotlight', 'Password AutoFill', 'VPN', 'Caller ID', 'Message filter']) {
    assert.equal(describeExtensions([label, label]), label);
  }
});

test('counts merge and the order is fixed, whatever order the labels come in', () => {
  const labels = ['Other', 'Notification content', 'Widget', 'Siri', 'Share', 'Notification service', 'Widget'];
  const expected = '2 widgets, Share, Notifications, Siri, Other';
  assert.equal(describeExtensions(labels), expected);
  assert.equal(describeExtensions([...labels].reverse()), expected);
});

test('a label the table does not know is counted as Other', () => {
  assert.equal(describeExtensions(['Widget', 'Teleport', 'Other']), 'Widget, 2 others');
});

test('no extensions give no text', () => {
  assert.equal(describeExtensions([]), '');
});

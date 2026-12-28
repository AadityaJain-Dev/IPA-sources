import assert from 'node:assert/strict';
import { test } from 'node:test';

import { extensionLabel } from '../src/extension-points.js';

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

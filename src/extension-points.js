// What each app extension is, by the NSExtensionPointIdentifier in its Info.plist.

const KINDS = [
  { label: 'Widget', points: ['com.apple.widgetkit-extension', 'com.apple.widget-extension'] },
  { label: 'Share', points: ['com.apple.share-services'] },
  { label: 'Notification service', points: ['com.apple.usernotifications.service'] },
  { label: 'Notification content', points: ['com.apple.usernotifications.content-extension'] },
  { label: 'Keyboard', points: ['com.apple.keyboard-service'] },
  { label: 'Safari extension', points: ['com.apple.Safari.web-extension'] },
  { label: 'Siri', points: ['com.apple.intents-service', 'com.apple.intents-ui-service', 'com.apple.appintents-extension'] },
  // Also every com.apple.broadcast-services-* point (extensionLabel).
  { label: 'Screen broadcast', points: [] },
  { label: 'Action', points: ['com.apple.ui-services', 'com.apple.services'] },
  { label: 'Content blocker', points: ['com.apple.Safari.content-blocker'] },
  { label: 'iMessage', points: ['com.apple.message-payload-provider'] },
  { label: 'Photo editing', points: ['com.apple.photo-editing'] },
  { label: 'Files', points: ['com.apple.fileprovider-nonui', 'com.apple.fileprovider-ui', 'com.apple.fileprovider-actionsui'] },
  { label: 'Quick Look', points: ['com.apple.quicklook.preview', 'com.apple.quicklook.thumbnail'] },
  { label: 'Spotlight', points: ['com.apple.spotlight.index'] },
  { label: 'Password AutoFill', points: ['com.apple.authentication-services-credential-provider-ui'] },
  { label: 'VPN', points: ['com.apple.networkextension.packet-tunnel', 'com.apple.networkextension.app-proxy'] },
  { label: 'Caller ID', points: ['com.apple.callkit.call-directory'] },
  { label: 'Message filter', points: ['com.apple.identitylookup.message-filter'] },
  { label: 'Lock Screen camera', points: ['com.apple.securecapture'] },
  { label: 'AR viewer', points: ['com.apple.ar.viewer'] },
];

const BY_POINT = new Map(KINDS.flatMap(({ label, points }) => points.map((point) => [point, label])));

/** The label for an extension point identifier; "Other" for one not listed above. */
export function extensionLabel(pointIdentifier) {
  // The value is read from a third-party Info.plist, so it can be of any type.
  if (typeof pointIdentifier !== 'string') return 'Other';
  if (pointIdentifier.startsWith('com.apple.broadcast-services-')) return 'Screen broadcast';
  return BY_POINT.get(pointIdentifier) ?? 'Other';
}

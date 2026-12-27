// What each app extension is, by the NSExtensionPointIdentifier in its Info.plist.

// In the order a description lists them. `as` is what a description calls a kind
// when that is not its label. A kind without `plural` is a feature that can be made
// of several extensions, so it is named once and never counted.
const KINDS = [
  { label: 'Widget', plural: 'widgets', points: ['com.apple.widgetkit-extension', 'com.apple.widget-extension'] },
  { label: 'Share', plural: 'Share extensions', points: ['com.apple.share-services'] },
  { label: 'Notification service', as: 'Notifications', points: ['com.apple.usernotifications.service'] },
  { label: 'Notification content', as: 'Notifications', points: ['com.apple.usernotifications.content-extension'] },
  { label: 'Keyboard', plural: 'keyboards', points: ['com.apple.keyboard-service'] },
  { label: 'Safari extension', plural: 'Safari extensions', points: ['com.apple.Safari.web-extension'] },
  { label: 'Siri', points: ['com.apple.intents-service', 'com.apple.intents-ui-service', 'com.apple.appintents-extension'] },
  // Also every com.apple.broadcast-services-* point (extensionLabel).
  { label: 'Screen broadcast', points: [] },
  { label: 'Action', plural: 'Action extensions', points: ['com.apple.ui-services', 'com.apple.services'] },
  { label: 'Content blocker', plural: 'content blockers', points: ['com.apple.Safari.content-blocker'] },
  { label: 'iMessage', plural: 'iMessage extensions', points: ['com.apple.message-payload-provider'] },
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
  { label: 'Other', plural: 'others', points: [] },
];

const BY_POINT = new Map(KINDS.flatMap(({ label, points }) => points.map((point) => [point, label])));

/** The label for an extension point identifier; "Other" for one not listed above. */
export function extensionLabel(pointIdentifier) {
  // The value is read from a third-party Info.plist, so it can be of any type.
  if (typeof pointIdentifier !== 'string') return 'Other';
  if (pointIdentifier.startsWith('com.apple.broadcast-services-')) return 'Screen broadcast';
  return BY_POINT.get(pointIdentifier) ?? 'Other';
}

/**
 * One line for a build's extensions, such as "2 widgets, Share, Notifications".
 * Takes one label per extension; a label not listed above counts as "Other".
 * Returns '' for none.
 */
export function describeExtensions(labels) {
  const known = new Set(KINDS.map(({ label }) => label));
  const counts = new Map();
  for (const label of labels) {
    const kind = known.has(label) ? label : 'Other';
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  const names = KINDS.filter(({ label }) => counts.has(label)).map(({ label, as, plural }) => {
    const count = counts.get(label);
    return count > 1 && plural ? `${count} ${plural}` : (as ?? label);
  });
  return [...new Set(names)].join(', ');
}

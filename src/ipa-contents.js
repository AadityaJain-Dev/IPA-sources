// Derives what an IPA contains from its zip file list and its Info.plist. See spec "IPA inspection" and ADR-0003.

export class IpaContentsError extends Error {}

const APP_INFO_PLIST = /^Payload\/([^/]+\.app)\/Info\.plist$/;
// Matches the .appex folder itself (directory entry) or any file inside it.
const EXTENSION = /^Payload\/[^/]+\.app\/(?:PlugIns|Extensions)\/([^/]+)\.appex(?:\/|$)/;
const LIBRARY = /^Payload\/[^/]+\.app\/(?:Frameworks\/)?([^/]+\.dylib)$/i;

/**
 * From central directory entries (or plain names), finds the app folder, its Info.plist entry,
 * the extensions and the injected libraries. Throws when the IPA has no `Payload/*.app/Info.plist`.
 */
export function describeFileList(entries) {
  const names = entries.map((entry) => (typeof entry === 'string' ? entry : entry.name).replaceAll('\\', '/'));
  const plistIndex = names.findIndex((name) => APP_INFO_PLIST.test(name));
  if (plistIndex === -1) throw new IpaContentsError('No Payload/*.app/Info.plist in the IPA.');
  const appFolder = `Payload/${names[plistIndex].match(APP_INFO_PLIST)[1]}/`;

  const extensions = new Set();
  const libraries = new Set();
  for (const name of names) {
    if (!name.startsWith(appFolder)) continue;
    const extension = name.match(EXTENSION);
    if (extension) extensions.add(extension[1]);
    const library = name.match(LIBRARY);
    if (library && !/^libswift/i.test(library[1])) libraries.add(library[1]);
  }

  return {
    appFolder,
    infoPlist: entries[plistIndex],
    extensions: [...extensions].sort(),
    libraries: [...libraries].sort(),
  };
}

const DEVICE_FAMILIES = { 1: 'iphone', 2: 'ipad', 3: 'appletv', 4: 'watch', 6: 'mac' };

const asString = (value) => (typeof value === 'string' && value.trim() !== '' ? value.trim() : null);

/** Takes the facts the spec needs from a parsed Info.plist. */
export function infoPlistFacts(plist) {
  if (!plist || typeof plist !== 'object' || Array.isArray(plist)) {
    throw new IpaContentsError('Info.plist is not a dictionary.');
  }
  const bundleID = asString(plist.CFBundleIdentifier);
  if (!bundleID) throw new IpaContentsError('Info.plist has no CFBundleIdentifier.');
  let families = plist.UIDeviceFamily;
  if (families !== undefined && !Array.isArray(families)) families = [families];
  const deviceFamilies = (families ?? [1])
    .map((value) => DEVICE_FAMILIES[Number(value)])
    .filter(Boolean);
  return {
    bundleID,
    minOSVersion: asString(plist.MinimumOSVersion),
    deviceFamilies: [...new Set(deviceFamilies)],
    version: asString(plist.CFBundleShortVersionString),
    buildVersion: asString(plist.CFBundleVersion),
  };
}

/** Normalizes an injected library name for the Fingerprint: basename, lowercase, no `.dylib`, no digits or punctuation. */
export function normalizeLibraryName(name) {
  return name
    .split('/')
    .pop()
    .toLowerCase()
    .replace(/\.dylib$/, '')
    .replace(/[^a-z]/g, '');
}

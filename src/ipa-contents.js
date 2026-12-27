// Derives what an IPA contains from its zip file list and its Info.plist. See spec "IPA inspection" and ADR-0003.

export class IpaContentsError extends Error {}

const APP_INFO_PLIST = /^Payload\/([^/]+\.app)\/Info\.plist$/;
// Matches the .appex folder itself (directory entry) or any file inside it.
const EXTENSION = /^Payload\/[^/]+\.app\/(?:PlugIns|Extensions)\/([^/]+)\.appex(?:\/|$)/;
const LIBRARY = /^Payload\/[^/]+\.app\/(?:Frameworks\/)?([^/]+\.dylib)$/i;

// The next four match a path inside the app folder.
const FRAMEWORK = /^Frameworks\/([^/]+)\.framework\//i;
const BUNDLE = /^([^/]+)\.bundle\//i;
/** What is kept of a **Tweak File** bundle, and what shows a bundle is the tweak's own: its folder, name and file. */
const BUNDLE_FILE = /^((?:.*\/)?([^/]+)\.bundle)\/(Root\.plist|(?:en|Base)\.lproj\/[^/]+\.strings)$/i;
/** Apple's Settings.bundle is the app's page in the Settings app, and a framework's bundle belongs to the framework. */
const NEVER_A_TWEAKS = /(^|\/)(Settings\.bundle|[^/]+\.framework)\//i;

const DYLIB = /\.dylib$/i;
const SWIFT = /(^|\/)libswift[^/]*$/i;
/** 1980-01-01 as a DOS date: the date a tool writes when it has none. */
const NO_DATE = (1 << 5) | 1;

// The names come from an untrusted zip, so what goes into a record is bounded. Real IPAs are far below this.
const MAX_LISTED = 1000;
const MAX_PATH = 1024;
const listed = (values) => [...values].filter((value) => value.length <= MAX_PATH).sort().slice(0, MAX_LISTED);

/**
 * The **Tweak Files** among an app's files (path inside the app → file): every `.dylib` but Swift's, and the
 * `Root.plist` and English `.strings` of a tweak's own bundle, which holds a `Root.plist` or is named after a `.dylib`.
 */
function tweakFilesOf(files) {
  const paths = [...files.keys()];
  const dylibs = paths.filter((path) => DYLIB.test(path) && !SWIFT.test(path));
  const dylibNames = new Set(dylibs.map((path) => path.split('/').pop().replace(DYLIB, '').toLowerCase()));
  const inBundles = paths
    .filter((path) => !NEVER_A_TWEAKS.test(path))
    .map((path) => path.match(BUNDLE_FILE))
    .filter(Boolean);
  const withRootPlist = new Set(inBundles.filter(([, , , file]) => file.toLowerCase() === 'root.plist').map(([, folder]) => folder));
  const own = inBundles.filter(([, folder, name]) => withRootPlist.has(folder) || dylibNames.has(name.toLowerCase()));
  return listed([...dylibs, ...own.map(([path]) => path)]).map((path) => files.get(path));
}

/** A DOS date and time as `YYYY-MM-DDTHH:MM:SS` (local time, no zone), or null when it is not a real one. */
function fileTime(dosDate, dosTime) {
  const two = (n) => String(n).padStart(2, '0');
  const day = `${1980 + (dosDate >> 9)}-${two((dosDate >> 5) & 15)}-${two(dosDate & 31)}`;
  const text = `${day}T${two(dosTime >> 11)}:${two((dosTime >> 5) & 63)}:${two((dosTime & 31) * 2)}`;
  const date = new Date(`${text}Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text) ? text : null;
}

/** The newest file time in the file list, or null when no file has a real date. */
function newestFileTime(entries) {
  let newest = null;
  for (const { dosDate, dosTime } of entries) {
    if (!dosDate || dosDate === NO_DATE) continue;
    const time = fileTime(dosDate, dosTime);
    if (time && (!newest || time > newest)) newest = time;
  }
  return newest;
}

/**
 * From central directory entries (or plain names), finds the app folder, its Info.plist entry, the extensions,
 * the injected libraries and the other facts the file list holds. A Tweak File's path is inside the app folder.
 * Throws when the IPA has no `Payload/*.app/Info.plist`.
 */
export function describeFileList(entries) {
  const names = entries.map((entry) => (typeof entry === 'string' ? entry : entry.name).replaceAll('\\', '/'));
  const plistIndex = names.findIndex((name) => APP_INFO_PLIST.test(name));
  if (plistIndex === -1) throw new IpaContentsError('No Payload/*.app/Info.plist in the IPA.');
  const appFolder = `Payload/${names[plistIndex].match(APP_INFO_PLIST)[1]}/`;

  const extensions = new Set();
  const libraries = new Set();
  const frameworks = new Set();
  const bundles = new Set();
  const files = new Map();
  for (const [index, name] of names.entries()) {
    if (!name.startsWith(appFolder)) continue;
    const path = name.slice(appFolder.length);
    const framework = path.match(FRAMEWORK);
    if (framework) frameworks.add(framework[1]);
    const bundle = path.match(BUNDLE);
    if (bundle) bundles.add(bundle[1]);
    // A path listed twice counts once, as its first record: the one `readZipEntry` reads.
    if (!path.endsWith('/') && !files.has(path)) files.set(path, { path, crc32: entries[index].crc32, size: entries[index].uncompressedSize });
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
    frameworks: listed(frameworks),
    bundles: listed(bundles),
    tweakFiles: tweakFilesOf(files),
    hasITunesMetadata: names.includes('iTunesMetadata.plist'),
    packedAt: newestFileTime(entries),
  };
}

const DEVICE_FAMILIES = { 1: 'iphone', 2: 'ipad', 3: 'appletv', 4: 'watch', 6: 'mac' };

const asString = (value) => (typeof value === 'string' && value.trim() !== '' ? value.trim() : null);

// An Info.plist is untrusted, so the new strings and lists are bounded: none of them can fill the facts store.
const MAX_STRING = 256;
const MAX_ITEMS = 100;
const asShortString = (value) => (asString(value)?.length <= MAX_STRING ? asString(value) : null);
const shortStrings = (value) => (Array.isArray(value) ? value : []).map(asShortString).filter(Boolean).slice(0, MAX_ITEMS);

/** The icon names of `CFBundleIcons`, or of the older keys when it gives none. */
function iconFiles(plist) {
  const current = shortStrings(plist.CFBundleIcons?.CFBundlePrimaryIcon?.CFBundleIconFiles);
  if (current.length) return current;
  const older = shortStrings(plist.CFBundleIconFiles);
  return older.length ? older : shortStrings([plist.CFBundleIconFile]);
}

/** `UIRequiredDeviceCapabilities` is a list, or a dictionary in which the required ones are `true`. */
function requiredCapabilities(value) {
  if (Array.isArray(value)) return shortStrings(value);
  return shortStrings(Object.keys(value ?? {}).filter((key) => value[key] === true));
}

/** The names of the `NS…UsageDescription` keys. Their texts are not kept. */
const permissionKeys = (plist) => shortStrings(Object.keys(plist).filter((key) => /^NS\w*UsageDescription$/.test(key)).sort());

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
    displayName: asShortString(plist.CFBundleDisplayName) ?? asShortString(plist.CFBundleName),
    executable: asShortString(plist.CFBundleExecutable),
    iconFiles: iconFiles(plist),
    requiredCapabilities: requiredCapabilities(plist.UIRequiredDeviceCapabilities),
    permissions: permissionKeys(plist),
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

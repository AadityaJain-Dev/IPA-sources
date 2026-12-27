// What the Facts Summary takes from a version 2 record and the passes' stores (spec "Facts Summary"): the main tweaks
// and their versions, the Features, what the extensions are, and whether the tweak changed. Each answer is empty until
// the build has version 2 facts and the pass has read what it needs, so the summary keeps its plain layout until then.
//
// What the stores hold comes from third-party files, so nothing of it is shown that could name a person: from a
// tweak's strings only a version number is taken, load paths are only compared, and Features are filtered.
import { factsVersionOf, STATUS } from './facts-store.js';
import { normalizeLibraryName } from './ipa-contents.js';
import { namesSomeone } from './tweak-files.js';
import { settingsBundlesOf } from './settings-pass.js';
import { extensionTypeKey } from './extension-pass.js';
import { describeExtensions, extensionLabel } from './extension-points.js';

export const MAX_FEATURES = 8;
/** How many extensions of unknown type are named. */
const MAX_UNKNOWN = 3;

const isVersion2 = (facts) => factsVersionOf(facts) >= 2;
const baseName = (path) => path.split('/').pop();
/** A library or a load path, as the two are compared. */
const loadName = (path) => baseName(path).toLowerCase();

// ---- Tweaks ------------------------------------------------------------------

/** The injected libraries that are not ignored ones (config). */
function tweakLibraries(facts, ignored) {
  return (facts.libraries ?? []).filter((library) => !ignored.has(normalizeLibraryName(library)));
}

/** The tweak files pass's records of a library, which lies in the app folder or in its Frameworks. */
function recordsOf(facts, library, store) {
  const places = [library, `Frameworks/${library}`].map((path) => path.toLowerCase());
  return (facts.tweakFiles ?? [])
    .filter(({ path }) => places.includes(path.toLowerCase()))
    .map(({ crc32, size }) => store.get(`${crc32}:${size}`))
    .filter((record) => record?.status === STATUS.OK);
}

/**
 * The libraries without their helpers: those another tweak loads and the app itself does not. A library nothing is
 * seen to load stays, and so does every library when the main program was not read.
 */
function withoutHelpers(facts, records) {
  const libraries = [...records.keys()];
  if (!Array.isArray(facts.main?.loads)) return libraries;
  const byApp = new Set(facts.main.loads.map(loadName));
  const loaders = new Map(); // load name → the libraries that load it
  for (const [library, own] of records) {
    for (const load of own.flatMap((record) => record.loads ?? [])) {
      const name = loadName(load);
      if (!loaders.has(name)) loaders.set(name, new Set());
      loaders.get(name).add(library);
    }
  }
  const isHelper = (library) => !byApp.has(loadName(library)) && [...(loaders.get(loadName(library)) ?? [])].some((other) => other !== library);
  const main = libraries.filter((library) => !isHelper(library));
  // Tweaks that only load each other: none of them may vanish into an unmodified app.
  return main.length ? main : libraries;
}

const NAME_WITH_VERSION = /[-_ ]v?\d[\d.]*$/i;
const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The version a tweak's strings give next to its own name ("YTLite v5.2"), or null. A tweak holds many versions of
 * other things, so only one version so written is taken: none when two differ, and never the app's own.
 */
function versionOf(name, records, appVersion) {
  if (name.length < 3 || NAME_WITH_VERSION.test(name)) return null;
  const pattern = new RegExp(String.raw`(?<![a-z0-9])${escaped(name)}[ _:/-]{0,2}\(?(?:v|ver\.? ?|version )?(\d{1,4}(?:\.\d{1,4}){1,3})(?![0-9]|\.[0-9])`, 'gi');
  const found = new Set();
  for (const text of records.flatMap((record) => record.strings ?? [])) {
    // A version in a URL is that of whatever it links to.
    if (text.includes('://')) continue;
    for (const [, version] of text.matchAll(pattern)) if (version !== appVersion) found.add(version);
  }
  return found.size === 1 ? [...found][0] : null;
}

/**
 * The tweaks to list, as `{ name, version }` (`version` may be null): the injected libraries without the ignored ones,
 * by file name without `.dylib`. Once the tweak files pass has read them, helpers are left out and versions added.
 */
export function mainTweaks(facts, { ignoredLibraries = [], store = new Map() }) {
  const libraries = tweakLibraries(facts, new Set(ignoredLibraries));
  const records = new Map(libraries.map((library) => [library, isVersion2(facts) ? recordsOf(facts, library, store) : []]));
  const tweaks = new Map();
  for (const library of withoutHelpers(facts, records)) {
    const name = baseName(library).replace(/\.dylib$/i, '');
    if (!tweaks.has(name)) tweaks.set(name, { name, version: versionOf(name, records.get(library), facts.version) });
  }
  return [...tweaks.values()];
}

/** Each Tweak File's checksum. A library goes by its normalized name, so a version in the name hides no change. */
function checksums(facts, ignored) {
  const files = new Map();
  for (const { path, crc32, size } of facts.tweakFiles ?? []) {
    let key = path;
    if (/\.dylib$/i.test(path)) {
      const name = normalizeLibraryName(path);
      if (ignored.has(name)) continue;
      key = `dylib:${name}`;
    }
    if (!files.has(key)) files.set(key, []);
    files.get(key).push(`${crc32}:${size}`);
  }
  return new Map([...files].map(([key, sums]) => [key, sums.sort().join(',')]));
}

/**
 * Whether a Tweak File that the older build `previous` also has now has another checksum. Like the rest, it is said
 * only once the tweak files pass has read the newer build's tweak.
 */
export function tweakUpdated(facts, previous, { ignoredLibraries = [], store = new Map() }) {
  if (!previous?.tweakFiles || !isVersion2(facts)) return false;
  const ignored = new Set(ignoredLibraries);
  if (!tweakLibraries(facts, ignored).some((library) => recordsOf(facts, library, store).length)) return false;
  const before = checksums(previous, ignored);
  return [...checksums(facts, ignored)].some(([key, sum]) => before.has(key) && before.get(key) !== sum);
}

// ---- Features ----------------------------------------------------------------

/** A link or a social handle. `@2x` is an image's scale, not a handle. */
const ADDRESS = /:\/\/|\bwww\.|(?:^|[\s(])@[a-z_][a-z0-9_]/i;

/**
 * The first 8 setting names of the build's **Settings Bundles** and how many more there are, or null. Bundles named
 * after a listed tweak (`YTLite`, `YTLitePrefs`) come first, in the tweaks' order, then the others by folder: an
 * app's SDK can ship a bundle of its own.
 */
export function features(facts, { ignoredLibraries = [], store = new Map(), tweaks = [] }) {
  if (!isVersion2(facts)) return null;
  const stems = tweaks.map(({ name }) => normalizeLibraryName(name));
  const rank = (folder) => {
    const bundle = normalizeLibraryName(baseName(folder).replace(/\.bundle$/i, ''));
    const index = stems.findIndex((stem) => (stem.length < 3 ? stem !== '' && bundle === stem : bundle.startsWith(stem)));
    return index === -1 ? stems.length : index;
  };
  const bundles = settingsBundlesOf(facts, ignoredLibraries).sort((a, b) => rank(a.folder) - rank(b.folder) || a.folder.localeCompare(b.folder));
  const names = new Map(); // lowercased → as first written
  for (const { key } of bundles) {
    const record = store.get(key);
    if (record?.status !== STATUS.OK) continue;
    for (const name of record.features ?? []) {
      if (namesSomeone(name) || ADDRESS.test(name) || names.has(name.toLowerCase())) continue;
      names.set(name.toLowerCase(), name);
    }
  }
  if (!names.size) return null;
  return { names: [...names.values()].slice(0, MAX_FEATURES), more: Math.max(0, names.size - MAX_FEATURES) };
}

// ---- Extensions --------------------------------------------------------------

/**
 * What the build's extensions are, such as "2 widgets, Share", then the folder names of those not read yet. null when
 * not one type is known.
 */
export function extensionKinds(facts, { store = new Map() }) {
  // An unverified build has no bundle ID, so no type can be looked up.
  if (!isVersion2(facts) || !facts.bundleID) return null;
  const labels = [];
  const unknown = [];
  for (const name of facts.extensions ?? []) {
    const record = store.get(extensionTypeKey(facts.bundleID, name));
    // The label is worked out now, so that one added later also applies to what was read before.
    if (record?.status === STATUS.OK) labels.push(extensionLabel(record.extensionPoint));
    else unknown.push(name);
  }
  if (!labels.length) return null;
  const listed = [describeExtensions(labels), ...unknown.slice(0, MAX_UNKNOWN)].join(', ');
  return unknown.length > MAX_UNKNOWN ? `${listed} and ${unknown.length - MAX_UNKNOWN} more` : listed;
}

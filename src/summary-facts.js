// What the Facts Summary takes from a version 2 record and the tweak files pass's store (spec "Facts Summary"): the
// main tweaks and their versions. Until the build has version 2 facts and the pass has read what it needs, every
// injected library is a tweak and none has a version.
//
// What the store holds comes from third-party files, so nothing of it is shown that could name a person: from a
// tweak's strings only a version number is taken, and load paths are only compared.
import { factsVersionOf, STATUS } from './facts-store.js';
import { normalizeLibraryName } from './ipa-contents.js';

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

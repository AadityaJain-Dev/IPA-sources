// The settings bundles pass (spec "IPA inspection", *Settings bundles pass*): the Features of each distinct **Settings
// Bundle**, read once and kept under the key of the files that give them.
//
// The files are third-party and untrusted: they are only parsed, and every read is capped in size and number.
import { crc32 } from 'node:zlib';
import { normalizeLibraryName } from './ipa-contents.js';
import { FileError } from './ipa-reader.js';
import { parsePlist, PlistError } from './plist.js';
import { settingsLabels, featureLabelsFromStrings } from './settings-bundle.js';
import { parseStringsFile, MAX_STRINGS_BYTES } from './strings-file.js';
import { shownName } from './zip.js';

/** How many link items deep child panes are followed below Root.plist, and how many are read in all. */
export const MAX_PANE_DEPTH = 3;
export const MAX_PANES = 20;
/** How many of a bundle's English strings files are read. A real bundle has a few. */
export const MAX_STRINGS_FILES = 16;
const MAX_PLIST_BYTES = 1024 * 1024;

/** A **Tweak File** of a bundle: its folder, and `Root.plist` or the language of a strings file. */
const BUNDLE_FILE = /^(.*\.bundle)\/(?:(Root\.plist)|(en|Base)\.lproj\/[^/]+\.strings)$/i;
const LINK_CELLS = new Set(['PSLinkCell', 'PSChildPaneSpecifier']);

const byPath = (a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
const keyPart = (file) => `${file.crc32}:${file.size}`;

/**
 * The **Settings Bundles** of a build whose text can be its Features: `{ key, folder, rootPlist, strings }`, where
 * `key` is that of its record in the pass's store, `rootPlist` is a Tweak File or null and `strings` are the English
 * ones in path order (`en.lproj`, else `Base.lproj`).
 *
 * A build without a tweak library has none, whatever its bundles hold: an app's SDK can ship a bundle with a
 * `Root.plist`, which looks like a tweak's. A library in `ignoredLibraries` (config) is no tweak.
 */
export function settingsBundlesOf(facts, ignoredLibraries = []) {
  const ignored = new Set(ignoredLibraries.map((name) => name.toLowerCase()));
  if (!(facts.libraries ?? []).some((name) => !ignored.has(normalizeLibraryName(name)))) return [];

  const bundles = new Map(); // folder → { rootPlist, en, base }
  for (const file of facts.tweakFiles ?? []) {
    const match = file.path.match(BUNDLE_FILE);
    if (!match) continue;
    const [, folder, rootPlist, language] = match;
    if (!bundles.has(folder)) bundles.set(folder, { rootPlist: null, en: [], base: [] });
    if (rootPlist) bundles.get(folder).rootPlist = file;
    else bundles.get(folder)[language.toLowerCase()].push(file);
  }
  return [...bundles].map(([folder, { rootPlist, en, base }]) => {
    const strings = (en.length ? en : base).sort(byPath);
    return { key: (rootPlist ? [rootPlist] : strings).map(keyPart).join(','), folder, rootPlist, strings };
  });
}

/** A Tweak File's bytes, only if they are still the file the facts list: its key is made from that. */
async function readTweakFile(readFile, file, maxBytes) {
  const bytes = await readFile(file.path, { maxCompressed: maxBytes, maxBytes });
  if (bytes.length !== file.size || crc32(bytes) !== file.crc32) {
    throw new FileError(`${shownName(file.path)} is not the file the facts list.`);
  }
  return bytes;
}

const itemsOf = (plist) => (Array.isArray(plist?.items) ? plist.items : []);

/**
 * The plists a link item may open: any of its values that names one in the bundle itself. PreferenceLoader has no
 * one key for this (`File` in a child pane specifier, often the controller's own `pane` or the label otherwise).
 */
function panePaths(item, folder) {
  if (!LINK_CELLS.has(item?.cell) && !LINK_CELLS.has(item?.Type)) return [];
  return Object.values(item)
    .filter((value) => typeof value === 'string' && value !== '' && !/[/\\]/.test(value))
    .map((value) => `${folder}/${value.endsWith('.plist') ? value : `${value}.plist`}`);
}

/**
 * The items of Root.plist and of its child panes, breadth first. A pane that is not in the zip, is over the cap or
 * is no plist is left out; any other failure is thrown, so the key is tried again.
 */
async function allItems(root, { folder, rootPlist }, { readFile, ipa, appFolder }) {
  const inZip = new Map(ipa.entries.map((entry) => [entry.name.replaceAll('\\', '/'), entry]));
  const seen = new Set([rootPlist.path]);
  let items = itemsOf(root);
  let level = items;
  for (let depth = 1; depth <= MAX_PANE_DEPTH && level.length; depth += 1) {
    let next = [];
    for (const item of level) {
      for (const path of panePaths(item, folder)) {
        // `seen` holds the Root.plist too.
        if (seen.size > MAX_PANES) break;
        const entry = inZip.get(`${appFolder}${path}`);
        if (!entry || seen.has(path)) continue;
        seen.add(path);
        if (entry.compressedSize > MAX_PLIST_BYTES || entry.uncompressedSize > MAX_PLIST_BYTES) continue;
        try {
          next = next.concat(itemsOf(parsePlist(await readFile(path, { maxCompressed: MAX_PLIST_BYTES, maxBytes: MAX_PLIST_BYTES }))));
        } catch (error) {
          if (!(error instanceof PlistError)) throw error;
        }
      }
    }
    items = items.concat(next);
    level = next;
  }
  return items;
}

export const settingsBundlesPass = {
  name: 'settingsBundles',
  store: 'settings-bundles.jsonl',

  keys: (builds) => builds.flatMap(({ url, facts }) => settingsBundlesOf(facts).map((bundle) => ({ ...bundle, url }))),

  async read(bundle, helpers) {
    const english = new Map();
    for (const file of bundle.strings.slice(0, MAX_STRINGS_FILES)) {
      // The parser would give nothing for it.
      if (file.size > MAX_STRINGS_BYTES) continue;
      for (const [key, value] of parseStringsFile(await readTweakFile(helpers.readFile, file, MAX_STRINGS_BYTES))) english.set(key, value);
    }
    if (!bundle.rootPlist) return { features: featureLabelsFromStrings(english) };
    const root = parsePlist(await readTweakFile(helpers.readFile, bundle.rootPlist, MAX_PLIST_BYTES));
    return { features: settingsLabels({ items: await allItems(root, bundle, helpers) }, english) };
  },
};

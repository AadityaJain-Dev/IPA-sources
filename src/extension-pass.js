// The extension types pass (spec "IPA inspection", *Passes*): what each app extension is, from its own Info.plist,
// read once per (real bundle ID, extension folder name). The plist is untrusted: it is only parsed, under a size cap.
import { parsePlist, PlistError } from './plist.js';
import { extensionLabel } from './extension-points.js';
import { FileError } from './ipa-reader.js';
import { shownName } from './zip.js';

/** Where an app keeps its extensions: the older PlugIns, and Extensions for ExtensionKit ones. */
const FOLDERS = ['PlugIns', 'Extensions'];
/** Far more than a real extension's Info.plist, which is a few KB. */
const MAX_PLIST = 1024 * 1024;
const MAX_IDENTIFIER = 256;
/** An identifier that may be printed: a run's log is public, and the value comes from a third party. */
const PRINTABLE = /^[A-Za-z0-9._-]{1,128}$/;

/** The key of an extension's record. A folder name never holds a `/`, so the last one splits the two. */
export const extensionTypeKey = (bundleID, extension) => `${bundleID}/${extension}`;

/**
 * The extension point identifier of a parsed Info.plist: `NSExtension`'s, or the one ExtensionKit extensions use.
 * null when neither is a string of at most 256 characters.
 */
function pointIdentifier(plist) {
  const points = [plist.NSExtension?.NSExtensionPointIdentifier, plist.EXAppExtensionAttributes?.EXExtensionPointIdentifier];
  return points.find((point) => typeof point === 'string' && point !== '' && point.length <= MAX_IDENTIFIER) ?? null;
}

/** The terminal's progress line is cleared first, as for every other message of a run. */
const printLine = (message) => console.error(process.stderr.isTTY ? `\r\x1b[K${message}` : message);

/** The pass; `log` gets each extension point identifier that has no label yet, once. */
export function createExtensionTypesPass({ log = printLine } = {}) {
  const reported = new Set();
  return {
    name: 'extensionTypes',
    store: 'extension-types.json',

    // A build without a bundle ID is unverified: its Info.plist was not read.
    keys: (builds) =>
      builds.flatMap(({ url, facts }) =>
        facts.bundleID ? (facts.extensions ?? []).map((extension) => ({ key: extensionTypeKey(facts.bundleID, extension), url, extension })) : []),

    async read({ extension }, { ipa, appFolder, readFile }) {
      const paths = FOLDERS.map((folder) => `${folder}/${extension}.appex/Info.plist`);
      const names = new Set(ipa.entries.map((entry) => entry.name.replaceAll('\\', '/')));
      // With neither there, readFile says which file is missing.
      const path = paths.find((candidate) => names.has(`${appFolder}${candidate}`)) ?? paths[0];
      const bytes = await readFile(path, { maxCompressed: MAX_PLIST, maxBytes: MAX_PLIST });
      let plist;
      try {
        plist = parsePlist(bytes);
      } catch (error) {
        if (!(error instanceof PlistError)) throw error;
        throw new FileError(`${shownName(path)}: ${error.message}`);
      }
      if (!plist || typeof plist !== 'object' || Array.isArray(plist)) throw new FileError(`${shownName(path)} is not a dictionary.`);

      const extensionPoint = pointIdentifier(plist);
      const label = extensionLabel(extensionPoint);
      if (label === 'Other' && extensionPoint && !reported.has(extensionPoint)) {
        reported.add(extensionPoint);
        log(`extensionTypes: unknown extension point identifier: ${PRINTABLE.test(extensionPoint) ? extensionPoint : '(not shown)'}`);
      }
      return { extensionPoint, label };
    },
  };
}

export const extensionTypesPass = createExtensionTypesPass();

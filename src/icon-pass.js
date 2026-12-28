// App icons (spec "IPA inspection", *App icons pass*): the pass that reads one icon per bundle ID and Fingerprint from an
// IPA into the state folder, and the copies a build publishes for Entries that give no icon. An icon is an image from an
// untrusted IPA: only a standard PNG that cgbi.js hands back is ever stored.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { crc32 } from 'node:zlib';
import { toStandardPNG, MAX_BYTES } from './cgbi.js';
import { tintOf } from './tint.js';
import { replaceFile } from './fs-safe.js';
import { readPassStore } from './pass-store.js';
import { FileError } from './ipa-reader.js';
import { fingerprintOf } from './variants.js';
import { shownName } from './zip.js';

const STORE = 'app-icons.json';
/** The folder named after the store, in the state folder and in the site. */
const FOLDER = 'app-icons';
/** The most pictures of one IPA that are downloaded while looking for one that converts. */
const MAX_TRIED = 3;

/** A bundle ID that goes into a key. It comes from a third party, and without `|` it cannot pass for another's key. */
const SAFE_BUNDLE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,154}$/;
/** What a stored PNG is called: the CRC32 and size of the picture it was made from, as the zip's file list gives them. */
const ICON_FILE = /^\d+-\d+\.png$/;

const iconKey = (bundleID, fingerprintKey) => `${bundleID}|${fingerprintKey}`;

/** The iPhone pictures in the app folder that `iconFiles` names, largest first. */
function candidates(entries, appFolder, iconFiles) {
  const wanted = new Set(iconFiles.flatMap((name) => {
    const base = name.replace(/\.png$/i, '');
    return [base, `${base}@2x`, `${base}@3x`];
  }));
  return entries
    .map(({ name, crc32, compressedSize, uncompressedSize }) => ({ path: name.replaceAll('\\', '/'), crc32, compressedSize, size: uncompressedSize }))
    .filter(({ path, compressedSize, size }) => path.startsWith(appFolder) && size <= MAX_BYTES && compressedSize <= MAX_BYTES)
    .map((file) => ({ ...file, path: file.path.slice(appFolder.length) }))
    .filter(({ path }) => !path.includes('/') && /\.png$/i.test(path) && !/~ipad\.png$/i.test(path) && wanted.has(path.replace(/(~iphone)?\.png$/i, '')))
    .sort((a, b) => b.size - a.size || a.path.localeCompare(b.path));
}

const sorted = (names) => [...(names ?? [])].sort();

/**
 * One record per bundle ID and Fingerprint, so each tweak of an app has its own icon: { file (the PNG in app-icons/, or
 * null when there is none), url (the build last read), iconFiles (the newest build's icon names, which a re-read is
 * decided by), tint (the colour worked out from the file, or null; added by `tidy`) }. Keys whose pictures are the same
 * file share one PNG.
 */
export const appIconsPass = Object.freeze({
  name: 'appIcons',
  store: STORE,

  keys(builds, { config } = {}) {
    const newest = new Map(); // key → the icon names of its newest verified build
    const items = [];
    for (const { url, facts } of builds) {
      const { bundleID, iconFiles } = facts;
      // Records from before icon names were kept say nothing about them.
      if (!Array.isArray(iconFiles) || typeof bundleID !== 'string' || !SAFE_BUNDLE_ID.test(bundleID)) continue;
      const key = iconKey(bundleID, fingerprintOf(facts, config?.ignoredLibraries).key);
      if (!newest.has(key)) newest.set(key, iconFiles);
      const wanted = newest.get(key);
      if (wanted.length && iconFiles.length) items.push({ key, url, iconFiles, wanted });
    }
    return items;
  },

  stale: (record, item) => !isDeepStrictEqual(sorted(record.iconFiles), sorted(item.wanted)),

  async read({ url, iconFiles, wanted }, { ipa, appFolder, readFile, stateDir, previous }) {
    const folder = join(stateDir, FOLDER);
    let file = null;
    for (const candidate of candidates(ipa.entries, appFolder, iconFiles).slice(0, MAX_TRIED)) {
      const bytes = await readFile(candidate.path, { maxCompressed: MAX_BYTES, maxBytes: MAX_BYTES });
      // The file is named after what the zip's list says, so it must be that picture: another key may share it.
      if (crc32(bytes) !== candidate.crc32 || bytes.length !== candidate.size) throw new FileError(`${shownName(candidate.path)} is not the file the zip's file list described.`);
      const icon = toStandardPNG(bytes);
      if (!icon) continue;
      file = `${candidate.crc32}-${candidate.size}.png`;
      if (!existsSync(join(folder, file))) {
        mkdirSync(folder, { recursive: true });
        // Written beside the folder, which is committed whole, then moved into it.
        const temporary = join(stateDir, `${file}.tmp`);
        writeFileSync(temporary, icon);
        replaceFile(temporary, join(folder, file));
      }
      break;
    }
    // A newer build without a picture keeps the one an older build gave, so no app loses its icon.
    if (!file && previous?.file && existsSync(join(folder, previous.file))) file = previous.file;
    return { file, url, iconFiles: wanted };
  },

  /**
   * Records from before the Fingerprint was part of the key (no `|`) are never asked for again, so they go, and with
   * them, as with any picture that was replaced, the files no record names. A record with a file and no tint gets one
   * from the stored file, so a new or changed picture, or a record from before tints, needs no download for it.
   */
  tidy(records, { stateDir }) {
    for (const key of records.keys()) if (!key.includes('|')) records.delete(key);
    const folder = join(stateDir, FOLDER);
    if (!existsSync(folder)) return;
    const named = new Set([...records.values()].map((record) => record.file));
    for (const name of readdirSync(folder)) if (!named.has(name)) rmSync(join(folder, name), { force: true });

    const tints = new Map(); // file → tint: keys share files
    for (const [key, record] of records) {
      const { file } = record;
      if (record.tint !== undefined || !ICON_FILE.test(file) || !existsSync(join(folder, file))) continue;
      if (!tints.has(file)) tints.set(file, tintOf(readFileSync(join(folder, file))));
      records.set(key, { ...record, tint: tints.get(file) });
    }
  },
});

/**
 * The stored icons as a build uses them. Removes `<site>/app-icons/`; `urlFor(bundleID, fingerprintKey)` is the address
 * an app may use, or null; `tintFor(bundleID, fingerprintKey)` is the icon's tint, or null; `publish(pairs)` copies the icons of the `[bundleID, fingerprintKey]` pairs that do.
 */
export function openAppIcons({ stateDir, site, baseURL }) {
  const out = join(site, FOLDER);
  rmSync(out, { recursive: true, force: true });
  const records = readPassStore(join(stateDir, STORE));
  const fileOf = (bundleID, fingerprintKey) => {
    const name = records.get(iconKey(bundleID, fingerprintKey))?.file;
    return typeof name === 'string' && ICON_FILE.test(name) && existsSync(join(stateDir, FOLDER, name)) ? name : null;
  };
  return {
    urlFor(bundleID, fingerprintKey) {
      const name = fileOf(bundleID, fingerprintKey);
      return name ? `${baseURL}/${FOLDER}/${name}` : null;
    },
    tintFor(bundleID, fingerprintKey) {
      const tint = records.get(iconKey(bundleID, fingerprintKey))?.tint;
      return typeof tint === 'string' && /^[0-9a-f]{6}$/.test(tint) ? tint : null;
    },
    publish(pairs) {
      for (const name of new Set(pairs.map((pair) => fileOf(...pair)).filter(Boolean))) {
        mkdirSync(out, { recursive: true });
        copyFileSync(join(stateDir, FOLDER, name), join(out, name));
      }
    },
  };
}

// App icons (spec "IPA inspection", *App icons pass*): the pass that reads one icon per App from its IPA into the state
// folder, and the copies a build publishes for Entries that give no icon. An icon is an image from an untrusted IPA:
// only a standard PNG that cgbi.js hands back is ever stored.
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { toStandardPNG, MAX_BYTES } from './cgbi.js';
import { replaceFile } from './fs-safe.js';
import { readPassStore } from './pass-store.js';

const STORE = 'app-icons.json';
/** The folder named after the store, in the state folder and in the site. */
const FOLDER = 'app-icons';
/** The most pictures of one IPA that are downloaded while looking for one that converts. */
const MAX_TRIED = 3;

/** What an icon's file may be named after: nothing with a path in it, a space or a leading dot. */
const SAFE_BUNDLE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,154}$/;
/** Names Windows keeps for devices, with or without an extension. A seed may run on Windows. */
const DEVICE_NAME = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i;

/**
 * The file name of an App's icon, or null when its bundle ID (which comes from a third party) cannot be one. Windows
 * ignores case in file names, so an ID with capitals is lowercased and told apart by a hash of the ID as written.
 */
export function iconFileName(bundleID) {
  if (typeof bundleID !== 'string' || !SAFE_BUNDLE_ID.test(bundleID) || DEVICE_NAME.test(bundleID)) return null;
  const lower = bundleID.toLowerCase();
  if (lower === bundleID) return `${bundleID}.png`;
  return `${lower}~${createHash('sha256').update(bundleID).digest('hex').slice(0, 8)}.png`;
}

/** The iPhone pictures in the app folder that `iconFiles` names, largest first. */
function candidates(entries, appFolder, iconFiles) {
  const wanted = new Set(iconFiles.flatMap((name) => {
    const base = name.replace(/\.png$/i, '');
    return [base, `${base}@2x`, `${base}@3x`];
  }));
  return entries
    .map(({ name, compressedSize, uncompressedSize }) => ({ path: name.replaceAll('\\', '/'), compressedSize, size: uncompressedSize }))
    .filter(({ path, compressedSize, size }) => path.startsWith(appFolder) && size <= MAX_BYTES && compressedSize <= MAX_BYTES)
    .map((file) => ({ ...file, path: file.path.slice(appFolder.length) }))
    .filter(({ path }) => !path.includes('/') && /\.png$/i.test(path) && !/~ipad\.png$/i.test(path) && wanted.has(path.replace(/(~iphone)?\.png$/i, '')))
    .sort((a, b) => b.size - a.size || a.path.localeCompare(b.path));
}

const sorted = (names) => [...(names ?? [])].sort();

/**
 * One record per real bundle ID: { file (the PNG in app-icons/, or null when there is none), url (the build last read),
 * iconFiles (the newest build's icon names, which a re-read is decided by) }.
 */
export const appIconsPass = Object.freeze({
  name: 'appIcons',
  store: STORE,

  keys(builds) {
    const newest = new Map(); // bundle ID → the icon names of its newest verified build
    const items = [];
    for (const { url, facts } of builds) {
      const { bundleID, iconFiles } = facts;
      // Records from before icon names were kept say nothing about them.
      if (!Array.isArray(iconFiles) || !iconFileName(bundleID)) continue;
      if (!newest.has(bundleID)) newest.set(bundleID, iconFiles);
      const wanted = newest.get(bundleID);
      if (wanted.length && iconFiles.length) items.push({ key: bundleID, url, iconFiles, wanted });
    }
    return items;
  },

  stale: (record, item) => !isDeepStrictEqual(sorted(record.iconFiles), sorted(item.wanted)),

  async read({ key, url, iconFiles, wanted }, { ipa, appFolder, readFile, stateDir }) {
    const name = iconFileName(key);
    const path = join(stateDir, FOLDER, name);
    let icon = null;
    for (const candidate of candidates(ipa.entries, appFolder, iconFiles).slice(0, MAX_TRIED)) {
      icon = toStandardPNG(await readFile(candidate.path, { maxCompressed: MAX_BYTES, maxBytes: MAX_BYTES }));
      if (icon) break;
    }
    if (icon) {
      mkdirSync(join(stateDir, FOLDER), { recursive: true });
      // Written beside the folder, which is committed whole, then moved into it.
      const temporary = join(stateDir, `${name}.tmp`);
      writeFileSync(temporary, icon);
      replaceFile(temporary, path);
    }
    // A newer build without a picture keeps the one an older build gave, so no app loses its icon.
    return { file: icon || existsSync(path) ? name : null, url, iconFiles: wanted };
  },
});

/**
 * The stored icons as a build uses them. Removes `<site>/app-icons/`; `urlFor(bundleID)` is the address an app may use,
 * or null; `publish(bundleIDs)` copies the icons of the apps that do.
 */
export function openAppIcons({ stateDir, site, baseURL }) {
  const out = join(site, FOLDER);
  rmSync(out, { recursive: true, force: true });
  const records = readPassStore(join(stateDir, STORE));
  const fileOf = (bundleID) => {
    const record = records.get(bundleID);
    const name = record && iconFileName(bundleID);
    return name && record.file === name && existsSync(join(stateDir, FOLDER, name)) ? name : null;
  };
  return {
    urlFor(bundleID) {
      const name = fileOf(bundleID);
      return name ? `${baseURL}/${FOLDER}/${name}` : null;
    },
    publish(bundleIDs) {
      for (const name of bundleIDs.map(fileOf).filter(Boolean)) {
        mkdirSync(out, { recursive: true });
        copyFileSync(join(stateDir, FOLDER, name), join(out, name));
      }
    },
  };
}

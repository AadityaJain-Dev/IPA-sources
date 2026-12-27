// Takes the App Store facts from an IPA's iTunesMetadata.plist. See .scratch/ipa-reread/spec.md, "Small extra reads".
//
// The file also holds the downloader's Apple ID, name and purchase details. That is why this is an allowlist: only
// the keys below are ever returned, and nothing here throws, so no error message can quote the file. (The plist
// reader's own messages do quote it, so read the bytes through parseAppStore, not parsePlist.)

import { parsePlist } from './plist.js';

/** A real iTunesMetadata.plist is a few KB. */
export const MAX_PLIST_BYTES = 128 * 1024;
const MAX_STRING_LENGTH = 256;
const MAX_SUBGENRES = 16;

const isDictionary = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value) && !Buffer.isBuffer(value);

const own = (dictionary, key) => (Object.hasOwn(dictionary, key) ? dictionary[key] : undefined);

// Kept exactly as the plist gives it: no trimming, and nothing is cut short.
const string = (value) =>
  typeof value === 'string' && value.length <= MAX_STRING_LENGTH && value.trim() !== '' ? value : null;

/** A whole number, also when it is written as a string of digits. */
function wholeNumber(value) {
  const number = typeof value === 'string' && /^\d{1,16}$/.test(value) ? Number(value) : value;
  return Number.isSafeInteger(number) && number >= 0 ? number : null;
}

function subgenre(item) {
  if (!isDictionary(item)) return null;
  const genreId = wholeNumber(own(item, 'genreId'));
  const genre = string(own(item, 'genre'));
  return genreId === null || genre === null ? null : { genreId, genre };
}

const subgenres = (value) =>
  Array.isArray(value) ? value.map(subgenre).filter(Boolean).slice(0, MAX_SUBGENRES) : null;

const ALLOWLIST = {
  itemId: wholeNumber,
  softwareVersionBundleId: string,
  itemName: string,
  artistName: string,
  artistId: wholeNumber,
  genre: string,
  genreId: wholeNumber,
  subgenres,
  releaseDate: string,
};

/**
 * The `appStore` object from a parsed iTunesMetadata.plist: every allowlisted key, `null` when it is missing or of
 * the wrong type. Returns `null` when the plist is not a dictionary.
 */
export function appStoreFacts(plist) {
  if (!isDictionary(plist)) return null;
  return Object.fromEntries(Object.entries(ALLOWLIST).map(([key, read]) => [key, read(own(plist, key))]));
}

/** `appStoreFacts` from the file's bytes, or `null` when the file is broken or over MAX_PLIST_BYTES. */
export function parseAppStore(buffer) {
  if (buffer.length > MAX_PLIST_BYTES) return null;
  try {
    return appStoreFacts(parsePlist(buffer));
  } catch {
    // Dropped on purpose: the message can quote the file.
    return null;
  }
}

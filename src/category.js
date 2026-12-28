// The Store category of an app (spec "Source File format"): one table from App Store genres to AltStore's eight values,
// the aliases an Entry's own `category` may use, and each real bundle ID's genre across all Sources.
import { resolveEntry } from './variants.js';

/** The only values a Source File's `category` may have (docs/store-compatibility.md). */
export const CATEGORIES = Object.freeze(['developer', 'entertainment', 'games', 'lifestyle', 'photo-video', 'social', 'utilities', 'other']);

/** [genreId, English name, category]. Any other ID is `other`; game subgenres are added below. */
const GENRES = [
  [6014, 'Games', 'games'],
  [6008, 'Photo & Video', 'photo-video'],
  [6027, 'Graphics & Design', 'photo-video'],
  [6005, 'Social Networking', 'social'],
  [6026, 'Developer Tools', 'developer'],
  [6016, 'Entertainment', 'entertainment'],
  [6011, 'Music', 'entertainment'],
  [6018, 'Books', 'entertainment'],
  [6009, 'News', 'entertainment'],
  [6021, 'Magazines & Newspapers', 'entertainment'],
  [6012, 'Lifestyle', 'lifestyle'],
  [6013, 'Health & Fitness', 'lifestyle'],
  [6020, 'Medical', 'lifestyle'],
  [6023, 'Food & Drink', 'lifestyle'],
  [6024, 'Shopping', 'lifestyle'],
  [6003, 'Travel', 'lifestyle'],
  [6004, 'Sports', 'lifestyle'],
  [6002, 'Utilities', 'utilities'],
  [6007, 'Productivity', 'utilities'],
  [6000, 'Business', 'utilities'],
  [6015, 'Finance', 'utilities'],
  [6001, 'Weather', 'utilities'],
  [6006, 'Reference', 'utilities'],
  [6010, 'Navigation', 'utilities'],
  [6017, 'Education', 'utilities'],
  [6022, 'Catalogs', 'utilities'],
  [6025, 'Stickers', 'other'],
];
const SUBGENRES = Array.from({ length: 19 }, (_, i) => [7001 + i, 'games']);
const BY_ID = new Map([...GENRES.map(([id, , category]) => [id, category]), ...SUBGENRES]);
const BY_NAME = new Map(GENRES.map(([, name, category]) => [name, category]));
const ALIASES = new Map([
  ...CATEGORIES.map((category) => [category, category]),
  ['game', 'games'],
  ['photo & video', 'photo-video'],
  ['photo and video', 'photo-video'],
  ['photo', 'photo-video'],
  ['video', 'photo-video'],
  ['utility', 'utilities'],
  ['tools', 'utilities'],
  ['social networking', 'social'],
  ['developer tools', 'developer'],
]);

/**
 * The category of an App Store genre `{ genreId, genre }`: by the number, else by the English name. Null means there
 * is no genre.
 */
export function categoryOfGenre(value) {
  if (Number.isSafeInteger(value?.genreId)) return BY_ID.get(value.genreId) ?? 'other';
  if ((value?.genreId ?? null) !== null) return null;
  return BY_NAME.get(value?.genre) ?? null;
}

/** An Entry's own `category`, when it maps onto one of the eight values, else null. */
export function categoryOfText(value) {
  return typeof value === 'string' ? (ALIASES.get(value.trim().toLowerCase()) ?? null) : null;
}

/**
 * Real bundle ID → `{ genreId, genre }`: the genre of the newest build that has one in its iTunesMetadata.plist, else
 * the App Store record's primary genre. An ID with neither is left out. `records` is the App Store store.
 */
export function genresByBundleID(entries, facts, records) {
  const builds = entries.map((entry, order) => resolveEntry(entry, facts, order)).filter((build) => build.facts?.bundleID);
  builds.sort((a, b) => b.time - a.time || a.order - b.order);
  const genres = new Map();
  for (const { facts: { bundleID, appStore } } of builds) {
    if (!genres.has(bundleID) && categoryOfGenre(appStore)) genres.set(bundleID, { genreId: appStore.genreId, genre: appStore.genre });
  }
  for (const { facts: { bundleID } } of builds) {
    const record = records.get(bundleID);
    if (genres.has(bundleID) || record?.status !== 'ok') continue;
    const genre = { genreId: record.primaryGenreId, genre: record.primaryGenreName };
    if (categoryOfGenre(genre)) genres.set(bundleID, genre);
  }
  return genres;
}

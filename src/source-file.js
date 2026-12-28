// Builds one Source File from a Source's grouped Variants: AltSource + legacy ESign fields, Facts Summary,
// name labels and clash resolution, and validation so one bad app never breaks the file (spec "Source File format").
import { normalizeLibraryName } from './ipa-contents.js';
import { fingerprintOf } from './variants.js';
import { STATUS } from './facts-store.js';
import { mainTweaks } from './summary-facts.js';
import { CATEGORIES, categoryOfGenre, categoryOfText } from './category.js';

const SEPARATOR = '──────────';
const KIND_LABELS = { telegram: 'Telegram channel', repository: 'Repository', website: 'Website', developer: 'Developer’s own releases', mixed: 'Mixed Sources' };
// The same kinds, as they read inside a Source File's description.
const KIND_PHRASES = { telegram: 'a Telegram channel', repository: 'a repository', website: 'a website', developer: 'a developer’s own releases', mixed: 'mixed Sources' };
const DEVICE_NAMES = { iphone: 'iPhone', ipad: 'iPad', appletv: 'Apple TV', watch: 'Apple Watch', mac: 'Mac' };

// ---- Small helpers -----------------------------------------------------------

/** A valid http(s) URL, percent-encoded (a safe repair), or null. */
export function cleanURL(value) {
  if (typeof value !== 'string' || value.trim() === '') return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

// The two date forms AltStore and SideStore parse: a plain date, or whole seconds with a time zone (no fractions).
const STORE_DATE = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:Z|[+-]\d{2}:\d{2}))?$/;

/** A date in a form every Store reads (docs/store-compatibility.md), or null. */
export function storeDate(text) {
  if (typeof text !== 'string') return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return Number.isNaN(Date.parse(`${text}T00:00:00Z`)) ? null : text;
  const value = Date.parse(text);
  return Number.isNaN(value) ? null : new Date(value).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

/** Six hex digits, or null. Three are widened; eight are dropped, because AltStore reads them as ARGB and Feather as RGBA. */
export function cleanTint(value) {
  const hex = text(value).replace(/^#/, '');
  if (/^[0-9a-f]{6}$/i.test(hex)) return hex;
  if (/^[0-9a-f]{3}$/i.test(hex)) return hex.replace(/./g, '$&$&');
  return null;
}

const INT16_MAX = 32767;
const pixels = (n) => Number.isInteger(n) && n > 0 && n <= INT16_MAX;

/** One screenshot: a URL string, or { imageURL, width, height } when both sizes fit AltStore's Int16. */
function screenshot(item) {
  const url = cleanURL(typeof item === 'string' ? item : item?.imageURL);
  if (!url) return null;
  return typeof item === 'object' && pixels(item.width) && pixels(item.height) ? { imageURL: url, width: item.width, height: item.height } : url;
}

/**
 * The Entry's screenshots in the one shape every Store reads: `screenshots` as { iphone, ipad } (AltStore, SideStore,
 * BariStore) and `screenshotURLs` as iPhone URLs (Feather, Ksign). An iPad screenshot without a size is left out:
 * AltStore and SideStore reject the whole source for one.
 */
export function cleanScreenshots(entry) {
  const given = entry.screenshots;
  const groups = Array.isArray(given) ? { iphone: given } : given && typeof given === 'object' ? given : {};
  const list = (items) => (Array.isArray(items) ? items : []).map(screenshot).filter(Boolean);
  const iphone = list(groups.iphone);
  const ipad = list(groups.ipad).filter((item) => typeof item === 'object');
  const result = {};
  if (iphone.length || ipad.length) result.screenshots = { ...(iphone.length ? { iphone } : {}), ...(ipad.length ? { ipad } : {}) };
  const urls = iphone.length ? iphone.map((item) => item.imageURL ?? item) : (Array.isArray(entry.screenshotURLs) ? entry.screenshotURLs : []).map((u) => cleanURL(u)).filter(Boolean);
  if (urls.length) result.screenshotURLs = urls;
  return result;
}

/**
 * The App Store record's iPhone screenshots, at most 10, for an Entry that has none. The record is untrusted. iPad ones
 * are never taken: without their sizes AltStore rejects the whole source.
 */
function appStoreScreenshots(urls) {
  const iphone = (Array.isArray(urls) ? urls : []).map(cleanURL).filter(Boolean).slice(0, 10);
  return cleanScreenshots({ screenshots: iphone });
}

/** Problems with already-cleaned screenshots (a last guard; see cleanScreenshots). */
function screenshotProblems(app) {
  const problems = [];
  if (app.screenshotURLs !== undefined && !(Array.isArray(app.screenshotURLs) && app.screenshotURLs.every((u) => cleanURL(u) === u))) problems.push('bad screenshots: screenshotURLs must be URLs');
  if (app.screenshots === undefined) return problems;
  const groups = app.screenshots;
  const valid = (item, needsSize) => (typeof item === 'string' ? !needsSize && cleanURL(item) === item : cleanURL(item?.imageURL) === item?.imageURL && pixels(item.width) && pixels(item.height));
  if (!groups || typeof groups !== 'object' || Array.isArray(groups)) problems.push('bad screenshots: not { iphone, ipad }');
  else if (!(groups.iphone ?? []).every((item) => valid(item, false)) || !(groups.ipad ?? []).every((item) => valid(item, true))) problems.push('bad screenshots: an iPad screenshot needs a size, and every one a URL');
  return problems;
}

function fullDate(date) {
  const value = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(date) ? `${date}T00:00:00Z` : date);
  return new Date(value).toISOString().replace(/[-:T]/g, '').slice(0, 14);
}

const text = (value) => (typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : '');

/**
 * The app's Store category (spec "Source File format"): from the genre of the newest build of the Variant that has
 * one, else of the same App (`genres`, by real bundle ID), else from the newest Entry's own `category`. Returns
 * { category, unknown }: `unknown` is an Entry value that maps to nothing, published as `other`.
 */
function categoryFor(variant, entry, genres) {
  const own = variant.builds.map((build) => categoryOfGenre(build.facts?.appStore)).find(Boolean);
  if (own) return { category: own };
  const shared = categoryOfGenre(genres.get(variant.builds.find((build) => build.verified)?.bundleID));
  if (shared) return { category: shared };
  const category = categoryOfText(entry.category);
  if (category) return { category };
  // An Entry that names a category outside the list did categorise the app: `other`, and the report says what it wrote.
  const unknown = text(entry.category).toLowerCase().slice(0, 64);
  return unknown ? { category: 'other', unknown } : {};
}

/** Library names as shown to people: basename without `.dylib`, generic helpers left out. */
export function tweakNames(libraries = [], ignoredLibraries = []) {
  return mainTweaks({ libraries }, { ignoredLibraries }).map(({ name }) => name);
}

// ---- Labels ------------------------------------------------------------------

// "No jailbreak required" must not count, so jailbreak needs "only/required" without a "no"/"not" before it.
const NEEDS_JAILBREAK = String.raw`(?<!\bno\s)(?<!\bnot\s)(?:trollstore|jailbreak|jailbroken)[\s-]*(?:only|required|needed)|requires?\s+(?:a\s+)?(?:trollstore|jailbreak|jailbroken)|\bts\s+only\b`;
const TROLLSTORE_IN_TITLE = new RegExp(String.raw`trollstore|\.tipa\b|(?:^|[\s_\-[(])ts(?:$|[\s_\-.)\]])|${NEEDS_JAILBREAK}`, 'i');
const TROLLSTORE_IN_TEXT = new RegExp(NEEDS_JAILBREAK, 'i');

/** Does the Source's own text say this build needs TrollStore or a jailbreak? */
export function saysTrollStoreOnly(entry, url) {
  let fileName = '';
  try {
    fileName = decodeURIComponent(new URL(url).pathname.split('/').pop());
  } catch {
    fileName = '';
  }
  // Subtitles here are often full sentences ("works without TrollStore", "TS files"), so they get the strict rule.
  const titles = [entry.name, fileName].map(text);
  const bodies = [entry.subtitle, entry.localizedDescription, entry.versionDescription, entry.versions?.[0]?.localizedDescription].map(text);
  return titles.some((t) => TROLLSTORE_IN_TITLE.test(t)) || bodies.some((t) => TROLLSTORE_IN_TEXT.test(t));
}

function deviceLabel(facts) {
  if (!facts || facts.deviceFamilies?.includes('iphone')) return null;
  const first = facts.deviceFamilies?.[0];
  return first ? DEVICE_NAMES[first] : null;
}

// ---- Facts Summary --------------------------------------------------------------
// The whole layout, top to bottom: warnings, bullets, footer. Each part is one function below.

// Stores check an IPA's bundle ID against the one listed: AltStore always, SideStore unless turned off
// (docs/store-compatibility.md).
const CHANGED_ID_NOTE = '⚠ Listed under a changed bundle ID, so each different build of this app is listed and updated separately. AltStore can\'t install it. In SideStore turn off Settings → Advanced → User Customizations → Bundle Identifier Check.';

/** The minimum iOS the Source's own JSON gives, or ''. */
const sourceMinOS = (entry) => text(entry.minOSVersion ?? entry.versions?.[0]?.minOSVersion);

/** Only the warnings that apply. A build that was not read says so first. */
function summaryWarnings({ facts }, { record, trollStoreOnly, changedBundleID }) {
  const lines = [];
  if (!facts) {
    lines.push(record?.status === STATUS.UNREADABLE ? `⚠ Could not be verified (${record.reason ?? 'unreadable'}; rechecked weekly); details below are the Source's` : '⚠ Not yet verified; details below are the Source\'s');
  }
  if (facts?.unchecked) lines.push(`⚠ Unchecked: ${facts.unchecked}; details marked "Source says" are not from the IPA`);
  if (facts?.damaged) lines.push(`⚠ Damaged zip: ${facts.damaged}. It may not install.`);
  if (trollStoreOnly) lines.push('⚠ Source says: TrollStore/Jailbreak only');
  if (facts?.deviceFamilies && !facts.deviceFamilies.includes('iphone')) lines.push('⚠ Not made for iPhone');
  if (changedBundleID) lines.push(CHANGED_ID_NOTE);
  return lines;
}

/**
 * Tweaks and the bundle ID, then iOS, devices and App IDs. A build that was not read has only the Source's minimum iOS.
 * A tweak the tweak files pass has not read (summary-facts.js) keeps its file name, with no version.
 */
function summaryBullets({ facts, entry }, { ignoredLibraries, passStores }) {
  if (!facts) {
    const minOS = sourceMinOS(entry);
    return minOS ? [`• iOS ${minOS} or later`] : [];
  }
  const tweaks = mainTweaks(facts, { ignoredLibraries, store: passStores.tweakFiles });
  const shown = tweaks.map(({ name, version }) => (version ? `${name} ${version}` : name));
  const lines = [`• Tweaks: ${shown.length ? shown.join(', ') : 'none (unmodified app)'}`];
  // The IPA's own, which the app has once installed, also under a derived Variant ID. It is third-party text, so line
  // breaks and control characters become spaces: it cannot add lines of its own.
  if (facts.bundleID) lines.push(`• Bundle ID: ${facts.bundleID.replace(/[\s\p{C}]+/gu, ' ')}`);
  // Without the Info.plist (no bundle ID), the minimum iOS can only be what the Source says.
  const minOS = facts.minOSVersion ?? (facts.bundleID ? null : sourceMinOS(entry));
  const devices = (facts.deviceFamilies ?? []).map((d) => DEVICE_NAMES[d]).filter(Boolean);
  const support = [minOS ? `iOS ${minOS} or later${facts.minOSVersion ? '' : ' (Source says)'}` : null, devices.join(', ')].filter(Boolean);
  // Each extension takes an App ID of its own, besides the app's: a free Apple ID gets 10 in 7 days.
  const appIDs = (facts.extensions?.length ?? 0) + 1;
  if (appIDs > 1) support.push(`${support.length ? 'uses' : 'Uses'} ${appIDs} App IDs`);
  if (support.length) lines.push(`• ${support.join(' · ')}`);
  return lines;
}

/** How far the IPA was read, and who read it. Nothing for a build that was not. */
function summaryFooter({ facts }, { host }) {
  if (!facts) return [];
  const verified = facts.bundleID ? '✔ Verified from the IPA' : '✔ Partly verified from the IPA (file list only)';
  return [host ? `${verified} · ${host}` : verified];
}

/**
 * The Facts Summary that goes at the top of a description (spec "Facts Summary"). `host` is the site's, for the
 * footer. `passStores` are the passes' records by key that it shows from, `{ tweakFiles }`, optional.
 */
export function factsSummary(build, { record = null, trollStoreOnly = false, changedBundleID = false, ignoredLibraries = [], host = null, passStores = {} } = {}) {
  const options = { record, trollStoreOnly, changedBundleID, ignoredLibraries, host, passStores };
  return [summaryWarnings, summaryBullets, summaryFooter].flatMap((part) => part(build, options)).join('\n');
}

function describe(summary, original) {
  const body = text(original);
  return body ? `${summary}\n${SEPARATOR}\n${body}` : summary;
}

// ---- Apps --------------------------------------------------------------------

/**
 * One published version per kept build; a build that cannot be made valid is dropped (and reported).
 * Returns { version, problem }.
 */
function versionFor(build, variant, context) {
  const { entry } = build;
  const first = entry.versions?.[0] ?? {};
  const version = text(build.version);
  if (!version) return { problem: 'no version' };
  const date = storeDate(build.date);
  if (!date) return { problem: `bad date ${JSON.stringify(build.date)}` };
  const downloadURL = cleanURL(build.url);
  if (!downloadURL) return { problem: 'bad downloadURL' };
  let size = build.facts?.size ?? Number(entry.size ?? first.size);
  if (!Number.isSafeInteger(size) || size < 0) size = 0;
  const minOSVersion = text(build.facts?.minOSVersion ?? entry.minOSVersion ?? first.minOSVersion) || null;
  const trollStoreOnly = saysTrollStoreOnly(entry, build.url);
  const summary = factsSummary(build, {
    record: context.facts.get(build.url),
    trollStoreOnly,
    changedBundleID: !variant.keepsRealID,
    ignoredLibraries: context.ignoredLibraries,
    host: context.host,
    passStores: context.passStores,
  });
  const published = { version, ...(build.buildVersion ? { buildVersion: text(build.buildVersion) } : {}), date, downloadURL, size };
  if (minOSVersion) published.minOSVersion = minOSVersion;
  published.localizedDescription = describe(summary, first.localizedDescription ?? entry.versionDescription ?? entry.localizedDescription);
  return { version: published, summary, trollStoreOnly };
}

function appFor(variant, context) {
  const versions = [];
  const problems = [];
  let newest = null;
  for (const build of variant.builds) {
    const result = versionFor(build, variant, context);
    if (result.problem) {
      problems.push(`${build.name} (${build.url ?? 'no URL'}): ${result.problem}`);
      continue;
    }
    versions.push(result.version);
    newest ??= { build, ...result };
  }
  if (!newest) return { problems: [...problems, 'no valid version'] };

  const { entry } = newest.build;
  const app = {
    name: text(entry.name),
    bundleIdentifier: variant.id,
    bundleID: variant.id,
    developerName: text(entry.developerName) || context.source.name,
  };
  if (text(entry.subtitle)) app.subtitle = text(entry.subtitle);
  app.localizedDescription = describe(newest.summary, entry.localizedDescription);
  let iconURL = cleanURL(entry.iconURL ?? entry.icon);
  // The Fingerprint of the Variant's newest verified build; null for one that has none.
  const verified = variant.builds.find((build) => build.verified);
  const fingerprint = verified ? fingerprintOf(verified.facts, context.ignoredLibraries).key : null;
  // Only an Entry without an icon gets the one read from an IPA of this tweak; a Source's own is never replaced.
  const ours = iconURL || !verified ? null : context.appIcon(verified.bundleID, fingerprint);
  if (ours) iconURL = cleanURL(entry.icon) ?? ours;
  app.iconURL = iconURL;
  app.icon = iconURL;
  // Black is what the Aggregate Repo writes for every app, so only another colour was chosen by a feed.
  const chosen = cleanTint(entry.tintColor);
  app.tintColor = (chosen !== '000000' && chosen) || (verified && context.appTint(verified.bundleID, fingerprint)) || '000000';
  const { category, unknown } = categoryFor(variant, entry, context.genres);
  if (category) app.category = category;
  const own = cleanScreenshots(entry);
  // The real bundle ID only, from the IPA facts: an unverified app gets none.
  Object.assign(app, Object.keys(own).length ? own : appStoreScreenshots(context.storeScreenshots.get(newest.build.facts?.bundleID)));
  app.versions = versions;
  const latest = versions[0];
  Object.assign(app, {
    version: latest.version,
    versionDate: latest.date,
    versionDescription: latest.localizedDescription,
    downloadURL: latest.downloadURL,
    size: latest.size,
    ...(latest.minOSVersion ? { minOSVersion: latest.minOSVersion } : {}),
    fullDate: fullDate(latest.date),
    type: Number.isInteger(entry.type) ? entry.type : 1,
  });
  const labels = [];
  if (newest.trollStoreOnly && !/trollstore/i.test(app.name)) labels.push('TrollStore');
  const device = deviceLabel(newest.build.facts);
  if (device) labels.push(device);
  const ownIcon = ours && iconURL === ours ? [verified.bundleID, fingerprint] : null;
  return { app, labels, variant, fingerprint, newestTime: newest.build.time, problems, ownIcon, unknownCategory: unknown };
}

/** Checks one app against the rules every Store relies on. Returns a list of problems (empty when valid). */
export function validateApp(app) {
  const problems = [];
  for (const key of ['name', 'bundleIdentifier', 'developerName', 'localizedDescription']) {
    if (typeof app[key] !== 'string' || app[key].trim() === '') problems.push(`missing ${key}`);
  }
  if (!cleanURL(app.iconURL)) problems.push('iconURL is not a valid URL');
  if (!Array.isArray(app.versions) || app.versions.length === 0) problems.push('no versions');
  for (const version of app.versions ?? []) {
    if (typeof version.version !== 'string' || !version.version) problems.push('a version has no version string');
    if (typeof version.date !== 'string' || !STORE_DATE.test(version.date) || Number.isNaN(Date.parse(version.date))) problems.push(`bad date ${version.date}`);
    if (!cleanURL(version.downloadURL)) problems.push('bad downloadURL');
    if (!Number.isInteger(version.size)) problems.push('size is not an integer');
    if (version.minOSVersion !== undefined && typeof version.minOSVersion !== 'string') problems.push('minOSVersion is not a string');
  }
  if (app.tintColor !== undefined && !/^#?[0-9a-f]{6}$/i.test(app.tintColor)) problems.push('bad tintColor');
  problems.push(...screenshotProblems(app));
  if (app.category !== undefined && !CATEGORIES.includes(app.category)) problems.push('bad category');
  if ('marketplaceID' in app) problems.push('has marketplaceID');
  const seen = new Set();
  for (const version of app.versions ?? []) {
    const key = `${version.version}\u0000${version.buildVersion ?? ''}`;
    if (seen.has(key)) problems.push(`repeated version ${version.version}`);
    seen.add(key);
  }
  return problems;
}

/**
 * What tells this app apart from others with the same name: "No Plugins", a tweak only it has, or its ID suffix.
 * A fact the name already shows is skipped.
 */
function distinguishing(item, others, ignoredLibraries) {
  const candidates = [];
  const facts = item.variant.fingerprint;
  if (facts && !item.variant.key.startsWith('split:')) {
    const othersHaveExtensions = others.some((o) => o.variant.fingerprint?.hasExtensions);
    const noPlugins = !facts.hasExtensions && othersHaveExtensions;
    if (noPlugins && facts.libraries.length === 0) candidates.push('No Plugins');
    const theirs = new Set(others.flatMap((o) => o.variant.fingerprint?.libraries ?? []));
    candidates.push(...tweakNames(item.variant.builds[0].facts?.libraries ?? [], ignoredLibraries).filter((name) => !theirs.has(normalizeLibraryName(name))));
    if (noPlugins) candidates.push('No Plugins');
  }
  const name = item.app.name.toLowerCase().replace(/[^a-z0-9]/g, '');
  const fresh = candidates.find((tag) => !name.includes(tag.toLowerCase().replace(/[^a-z0-9]/g, '')));
  if (fresh) return fresh;
  if (item.variant.keepsRealID) return null;
  return item.app.bundleIdentifier.slice(item.variant.builds[0].bundleID.length + 1) || item.app.bundleIdentifier;
}

/** Adds labels, then makes names unique inside the file by appending the first differing fact. */
function finishNames(items, ignoredLibraries) {
  for (const item of items) {
    if (item.labels.length) item.app.name = `${item.app.name} (${item.labels.join(', ')})`;
  }
  const byName = new Map();
  for (const item of items) {
    const key = item.app.name.toLowerCase();
    if (!byName.has(key)) byName.set(key, []);
    byName.get(key).push(item);
  }
  for (const group of byName.values()) {
    if (group.length < 2) continue;
    for (const item of group) {
      const tag = distinguishing(item, group.filter((other) => other !== item), ignoredLibraries);
      if (tag) item.app.name = `${item.app.name} (${tag})`;
    }
  }
  const counts = new Map();
  for (const item of items) {
    const key = item.app.name.toLowerCase();
    const n = (counts.get(key) ?? 0) + 1;
    counts.set(key, n);
    if (n > 1) item.app.name = `${item.app.name} ${n}`;
  }
}

function defaultWebsite(source) {
  if (source.website) return source.website;
  for (const rule of source.match ?? []) {
    if (rule.telegram) return `https://t.me/${rule.telegram}`;
    if (rule.github) return `https://github.com/${rule.github}`;
  }
  return null;
}

function sourceDescription(source, count, host) {
  const apps = `${count.toLocaleString('en-US')} ${count === 1 ? 'app' : 'apps'}`;
  return `Apps from ${source.name}, ${KIND_PHRASES[source.kind] ?? 'a Source'}: ${apps}, builds checked from their IPAs and unchecked ones marked. Updated daily by ${host} from Alan’s Gigantic Repo and feeds.`;
}

/** Checks the fields a Source File has about its Source. Returns a list of problems (empty when valid). */
export function validateSourceFile(file) {
  const problems = [];
  if (typeof file.description !== 'string' || file.description.trim() === '') problems.push('missing description');
  if (file.tintColor !== undefined && !/^[0-9a-f]{6}$/i.test(file.tintColor)) problems.push('bad tintColor');
  return problems;
}

/**
 * Builds a Source File. `grouped` comes from groupVariants, `iconURL` and `iconTint` from publishIcons, `appIcon(bundleID,
 * fingerprintKey)` gives the address of the stored icon or null, `appTint` its tint or null, `passStores` is what factsSummary takes, `genres` maps a real
 * bundle ID to its App Store genre (category.js) and `storeScreenshots` to its App Store record's iPhone screenshot URLs. Returns
 * { file, stats, dropped, ownIcons, published, unknownCategories }. `dropped` lists apps and versions left out by validation, for the
 * report; `ownIcons` the `[bundleID, fingerprintKey]` of each app published with the stored icon; `published` each
 * app's `{ bundleIdentifier, fingerprint }`, the Fingerprint key null when the Variant is unverified; `unknownCategories` the Entry
 * `category` of each published app that needed it and could not be mapped.
 */
export function buildSourceFile(source, grouped, { config, facts, iconURL: sourceIcon, iconTint = null, appIcon = () => null, appTint = () => null, passStores = {}, genres = new Map(), storeScreenshots = new Map() }) {
  const context = { source, facts, appIcon, appTint, passStores, genres, storeScreenshots, ignoredLibraries: config.ignoredLibraries ?? [], host: new URL(config.baseURL).host };
  const items = [];
  const dropped = [];
  for (const appGroup of grouped.apps) {
    for (const variant of appGroup.variants) {
      const result = appFor(variant, context);
      if (!result.app) {
        dropped.push({ name: variant.builds[0]?.name, id: variant.id, problems: result.problems });
        continue;
      }
      const problems = validateApp(result.app);
      if (problems.length) {
        dropped.push({ name: result.app.name, id: variant.id, problems });
        continue;
      }
      if (result.problems.length) dropped.push({ name: result.app.name, id: variant.id, problems: result.problems, versionsOnly: true });
      items.push(result);
    }
  }
  items.sort((a, b) => b.newestTime - a.newestTime || a.app.bundleIdentifier.localeCompare(b.app.bundleIdentifier));
  // A repeated bundleIdentifier makes AltStore reject the whole file. Variant IDs are unique by design; this is a last guard.
  const seenIDs = new Set();
  for (let i = 0; i < items.length; i += 1) {
    const id = items[i].app.bundleIdentifier;
    if (seenIDs.has(id)) {
      dropped.push({ name: items[i].app.name, id, problems: ['repeated bundleIdentifier'] });
      items.splice(i, 1);
      i -= 1;
    } else seenIDs.add(id);
  }
  finishNames(items, context.ignoredLibraries);

  const iconURL = cleanURL(source.iconURL) ?? cleanURL(sourceIcon);
  const website = defaultWebsite(source);
  // The tint is our icon's, so it is left out when sources.json's own iconURL is shown instead.
  const tintColor = cleanURL(source.iconURL) ? null : cleanTint(iconTint);
  const file = {
    name: source.name,
    identifier: `${config.identifierPrefix}.${source.slug}`,
    subtitle: KIND_LABELS[source.kind] ?? 'Source',
    description: sourceDescription(source, items.length, context.host),
    sourceURL: `${config.baseURL}/sources/${source.slug}.json`,
    ...(iconURL ? { iconURL } : {}),
    ...(website ? { website } : {}),
    ...(tintColor ? { tintColor } : {}),
    META: { repoName: source.name, ...(iconURL ? { repoIcon: iconURL } : {}) },
    news: [],
    apps: items.map((item) => item.app),
  };

  // Both are made here, so a problem is a bug: better no build than a file a Store rejects.
  const invalid = validateSourceFile(file);
  if (invalid.length) throw new Error(`Source File ${source.slug}: ${invalid.join(', ')}`);

  const stats = {
    apps: items.length,
    entries: grouped.apps.reduce((sum, app) => sum + app.variants.reduce((s, v) => s + v.builds.length + v.duplicates.length, 0), 0),
    unverified: items.reduce((sum, item) => sum + item.variant.builds.filter((b) => !b.verified).length, 0),
    duplicateVersions: grouped.apps.reduce((sum, app) => sum + app.variants.reduce((s, v) => s + v.duplicates.length, 0), 0),
  };
  const published = items.map((item) => ({ bundleIdentifier: item.app.bundleIdentifier, fingerprint: item.fingerprint }));
  const unknownCategories = items.map((item) => item.unknownCategory).filter(Boolean);
  return { file, stats, dropped, ownIcons: items.map((item) => item.ownIcon).filter(Boolean), published, unknownCategories };
}

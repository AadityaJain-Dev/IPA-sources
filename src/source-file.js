// Builds one Source File from a Source's grouped Variants: AltSource + legacy ESign fields, Facts Summary,
// name labels and clash resolution, and validation so one bad app never breaks the file (spec "Source File format").
import { normalizeLibraryName } from './ipa-contents.js';
import { STATUS } from './facts-store.js';

const SEPARATOR = '──────────';
const INT32_MAX = 2147483647;
const KIND_LABELS = { telegram: 'Telegram channel', repository: 'Repository', website: 'Website', developer: 'Developer’s own releases', mixed: 'Mixed Sources' };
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

export function formatSize(bytes) {
  if (!Number.isSafeInteger(bytes) || bytes <= 0 || bytes >= INT32_MAX) return null;
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`;
  if (bytes >= 1e6) return `${Math.round(bytes / 1e6)} MB`;
  return `${Math.max(1, Math.round(bytes / 1e3))} KB`;
}

function isoDate(text) {
  if (typeof text !== 'string') return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return Number.isNaN(Date.parse(`${text}T00:00:00Z`)) ? null : text;
  const value = Date.parse(text);
  return Number.isNaN(value) ? null : new Date(value).toISOString();
}

function fullDate(date) {
  const value = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(date) ? `${date}T00:00:00Z` : date);
  return new Date(value).toISOString().replace(/[-:T]/g, '').slice(0, 14);
}

const text = (value) => (typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : '');

/** Library names as shown to people: basename without `.dylib`, generic helpers left out. */
export function tweakNames(libraries = [], ignoredLibraries = []) {
  const ignored = new Set(ignoredLibraries);
  const names = [];
  for (const library of libraries) {
    if (ignored.has(normalizeLibraryName(library))) continue;
    const name = library.split('/').pop().replace(/\.dylib$/i, '');
    if (!names.includes(name)) names.push(name);
  }
  return names;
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

/** The Facts Summary that goes at the top of a description (spec "Facts Summary"). */
export function factsSummary(build, { record = null, trollStoreOnly = false, ignoredLibraries = [] } = {}) {
  const lines = [];
  const facts = build.facts;
  if (facts) {
    const partial = !facts.bundleID;
    if (facts.unchecked) lines.push(`⚠ Unchecked: ${facts.unchecked}; details marked "Source says" are not from the IPA`);
    else lines.push(partial ? '✔ Partly verified from the IPA (file list only)' : '✔ Verified from the IPA');
    if (facts.damaged) lines.push(`⚠ Damaged zip: ${facts.damaged}. It may not install.`);
    const tweaks = tweakNames(facts.libraries, ignoredLibraries);
    lines.push(`• Tweaks: ${tweaks.length ? tweaks.join(', ') : 'none (unmodified app)'}`);
    const extensions = facts.extensions ?? [];
    lines.push(`• Extensions: ${extensions.length === 0 ? 'none' : `${extensions.length} (${extensions.slice(0, 3).join(', ')}${extensions.length > 3 ? '…' : ''})`}`);
    const devices = (facts.deviceFamilies ?? []).map((d) => DEVICE_NAMES[d]).filter(Boolean);
    const minOS = facts.minOSVersion ?? (partial ? text(build.entry.minOSVersion ?? build.entry.versions?.[0]?.minOSVersion) : null);
    lines.push(`• Devices: ${devices.length ? devices.join(', ') : 'unknown'}${minOS ? ` · Minimum iOS ${minOS}${facts.minOSVersion ? '' : ' (Source says)'}` : ''}`);
    const bundleID = facts.bundleID ?? build.jsonBundleID;
    if (bundleID) lines.push(`• Installs as: ${bundleID}${facts.bundleID ? '' : ' (Source says)'}`);
    const size = formatSize(facts.size);
    if (size) lines.push(`• Size: ${size}`);
  } else {
    const status = record?.status;
    lines.push(status === STATUS.UNREADABLE ? `⚠ Could not be verified (${record.reason ?? 'unreadable'}; rechecked weekly); details below are the Source's` : '⚠ Not yet verified; details below are the Source\'s');
    const minOS = text(build.entry.minOSVersion ?? build.entry.versions?.[0]?.minOSVersion);
    if (minOS) lines.push(`• Minimum iOS ${minOS}`);
    if (build.jsonBundleID) lines.push(`• Bundle ID: ${build.jsonBundleID}`);
    const size = formatSize(Number(build.entry.size ?? build.entry.versions?.[0]?.size));
    if (size) lines.push(`• Size: ${size}`);
  }
  if (trollStoreOnly) lines.push('⚠ Source says: TrollStore/Jailbreak only');
  if (facts && facts.deviceFamilies && !facts.deviceFamilies.includes('iphone')) lines.push('⚠ Not made for iPhone');
  return lines.join('\n');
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
function versionFor(build, context) {
  const { entry } = build;
  const first = entry.versions?.[0] ?? {};
  const version = text(build.version);
  if (!version) return { problem: 'no version' };
  const date = isoDate(build.date);
  if (!date) return { problem: `bad date ${JSON.stringify(build.date)}` };
  const downloadURL = cleanURL(build.url);
  if (!downloadURL) return { problem: 'bad downloadURL' };
  let size = build.facts?.size ?? Number(entry.size ?? first.size);
  if (!Number.isSafeInteger(size) || size < 0) size = 0;
  const minOSVersion = text(build.facts?.minOSVersion ?? entry.minOSVersion ?? first.minOSVersion) || null;
  const trollStoreOnly = saysTrollStoreOnly(entry, build.url);
  const summary = factsSummary(build, { record: context.facts.get(build.url), trollStoreOnly, ignoredLibraries: context.ignoredLibraries });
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
    const result = versionFor(build, context);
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
  const iconURL = cleanURL(entry.iconURL ?? entry.icon);
  app.iconURL = iconURL;
  app.icon = iconURL;
  const tint = text(entry.tintColor).replace(/^#/, '');
  if (/^(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(tint)) app.tintColor = tint;
  if (text(entry.category)) app.category = text(entry.category);
  if (entry.screenshots !== undefined) app.screenshots = entry.screenshots;
  if (Array.isArray(entry.screenshotURLs)) app.screenshotURLs = entry.screenshotURLs;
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
  return { app, labels, variant, newestTime: newest.build.time, problems };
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
    if (!isoDate(version.date)) problems.push(`bad date ${version.date}`);
    if (!cleanURL(version.downloadURL)) problems.push('bad downloadURL');
    if (!Number.isInteger(version.size)) problems.push('size is not an integer');
    if (version.minOSVersion !== undefined && typeof version.minOSVersion !== 'string') problems.push('minOSVersion is not a string');
  }
  if (app.tintColor !== undefined && !/^#?(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(app.tintColor)) problems.push('bad tintColor');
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

/**
 * Builds a Source File. `grouped` comes from groupVariants. Returns { file, stats, dropped }.
 * `dropped` lists apps and versions left out by validation, for the report.
 */
export function buildSourceFile(source, grouped, { aggregate, config, facts }) {
  const context = { source, facts, ignoredLibraries: config.ignoredLibraries ?? [] };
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

  const iconURL = cleanURL(source.iconURL) ?? cleanURL(aggregate.iconURL);
  const website = defaultWebsite(source);
  const file = {
    name: source.name,
    identifier: `${config.identifierPrefix}.${source.slug}`,
    subtitle: `${KIND_LABELS[source.kind] ?? 'Source'} · split from ${text(aggregate.name) || 'the Aggregate Repo'}`,
    sourceURL: `${config.baseURL}/sources/${source.slug}.json`,
    ...(iconURL ? { iconURL } : {}),
    ...(website ? { website } : {}),
    META: { repoName: source.name, ...(iconURL ? { repoIcon: iconURL } : {}) },
    news: [],
    apps: items.map((item) => item.app),
  };

  const stats = {
    apps: items.length,
    entries: grouped.apps.reduce((sum, app) => sum + app.variants.reduce((s, v) => s + v.builds.length + v.duplicates.length, 0), 0),
    unverified: items.reduce((sum, item) => sum + item.variant.builds.filter((b) => !b.verified).length, 0),
    duplicateVersions: grouped.apps.reduce((sum, app) => sum + app.variants.reduce((s, v) => s + v.duplicates.length, 0), 0),
  };
  return { file, stats, dropped };
}

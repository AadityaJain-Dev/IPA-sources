// Groups a Source's Entries into Apps and Variants and gives every Variant a pinned Variant ID
// (spec "Variants", ADR-0002, ADR-0003). The registry is the memory that keeps published IDs stable.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { replaceFile } from './fs-safe.js';
import { dirname } from 'node:path';
import { normalizeLibraryName } from './ipa-contents.js';
import { STATUS } from './facts-store.js';

export class VariantsError extends Error {}

const SUFFIX_MAX = 40;

// ---- Registry ---------------------------------------------------------------

export function emptyRegistry() {
  return { version: 1, libraries: [], sources: {} };
}

export function loadRegistry(path) {
  if (!existsSync(path)) return emptyRegistry();
  const registry = JSON.parse(readFileSync(path, 'utf8'));
  if (registry?.version !== 1 || typeof registry.sources !== 'object') {
    throw new VariantsError(`${path} is not a Variant registry (version 1).`);
  }
  registry.libraries ??= [];
  return registry;
}

function sortKeys(value) {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, sortKeys(value[key])]));
  }
  return value;
}

/** Writes the registry with sorted keys, so daily git diffs stay small. */
export function saveRegistry(path, registry) {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(sortKeys(registry), null, 2)}\n`);
  replaceFile(temporary, path);
}

// ---- Entries and Fingerprints -----------------------------------------------

function dateValue(text) {
  if (typeof text !== 'string') return 0;
  const value = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(text) ? `${text}T00:00:00Z` : text);
  return Number.isNaN(value) ? 0 : value;
}

const asText = (value) => (value === undefined || value === null || value === '' ? null : String(value));

/** One build as published: the Entry plus what its IPA says. The IPA's facts win over the JSON. */
export function resolveEntry(entry, factsByURL, order = 0) {
  const url = entry.downloadURL ?? entry.versions?.[0]?.downloadURL ?? null;
  const record = url ? factsByURL.get(url) : undefined;
  const facts = record?.status === STATUS.OK ? record : null;
  const first = entry.versions?.[0] ?? {};
  return {
    entry,
    order,
    url,
    facts,
    status: record?.status ?? 'unread',
    // Only an IPA whose Info.plist was read is verified: Variant IDs are pinned from verified builds alone.
    verified: Boolean(facts?.bundleID),
    jsonBundleID: asText(entry.bundleIdentifier ?? entry.bundleID),
    bundleID: facts?.bundleID ?? asText(entry.bundleIdentifier ?? entry.bundleID),
    name: String(entry.name ?? '').trim(),
    version: facts?.version ?? asText(entry.version ?? first.version),
    buildVersion: facts?.buildVersion ?? asText(entry.buildVersion ?? first.buildVersion),
    date: asText(entry.versionDate ?? first.date),
    time: dateValue(entry.versionDate ?? first.date),
  };
}

/** The Fingerprint of a verified build: its tweak libraries (normalized, helpers left out) and whether it has extensions. */
export function fingerprintOf(facts, ignoredLibraries = []) {
  const ignored = new Set(ignoredLibraries.map((name) => name.toLowerCase()));
  const libraries = [...new Set((facts.libraries ?? []).map(normalizeLibraryName))].filter((name) => name && !ignored.has(name)).sort();
  const hasExtensions = (facts.extensions ?? []).length > 0;
  return { key: `${libraries.length ? libraries.join('+') : 'none'}|${hasExtensions ? 'ext' : 'noext'}`, libraries, hasExtensions };
}

// ---- Variant ID ------------------------------------------------------------

const VERSION_TOKENS = [
  /\bios\s*\d+(?:\.\d+)*\s*\+?/g, // "iOS 15+"
  /\b(?:beta|build|b|v|ver|version)\s*\d+(?:\.\d+)*[a-z]?\b/g, // "beta 24", "b24", "v9.51.1", "build 10"
  /\b\d+(?:\.\d+)+[a-z]?\b/g, // "1.2.2", "1.4.1k"
  /\b\d+\b/g, // stray numbers
];

/** Steps 1–4 of the spec's normalization: accents, case, version-like tokens, separators. */
export function normalizeText(text) {
  let value = String(text ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/_/g, ' ');
  for (const pattern of VERSION_TOKENS) value = value.replace(pattern, ' ');
  return value.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

function cut(text, max) {
  return text.slice(0, max).replace(/-+$/, '');
}

/**
 * The `<tweak>[-<maker>]` suffix for a derived Variant ID.
 * The tweak comes from the Entry name, without words that only repeat the bundle ID; when nothing is left,
 * it comes from the Fingerprint (library names, or "no-extensions"/"unmodified"); otherwise "variant".
 */
export function variantSuffix({ name, realBundleID, fingerprint = null, makers = [] }) {
  const idWords = new Set(String(realBundleID).toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length >= 3));
  let tweak = normalizeText(name).split('-').filter((word, i, all) => word && !idWords.has(word) && all.indexOf(word) === i).join('-');
  if (!tweak && fingerprint) {
    if (fingerprint.libraries.length) tweak = normalizeText(fingerprint.libraries.join(' '));
    else tweak = fingerprint.hasExtensions ? 'unmodified' : 'no-extensions';
  }
  if (!tweak) tweak = 'variant';

  // A maker counts only when it is written as a whole word in the name, or inside a library name. Never guessed.
  const nameWords = `-${normalizeText(name)}-`;
  const libraries = (fingerprint?.libraries ?? []).map((lib) => lib.replace(/[^a-z0-9]/g, ''));
  const makerSlug = makers.map(normalizeText).find((slug) => slug && (nameWords.includes(`-${slug}-`) || libraries.some((lib) => lib.includes(slug.replace(/-/g, '')))));
  const withMaker = makerSlug && !tweak.replace(/-/g, '').includes(makerSlug.replace(/-/g, '')) ? `${tweak}-${makerSlug}` : tweak;
  return cut(withMaker, SUFFIX_MAX) || 'variant';
}

function uniqueID(base, used) {
  let id = base;
  for (let n = 2; used.has(id.toLowerCase()); n += 1) id = `${base}-${n}`;
  used.add(id.toLowerCase());
  return id;
}

// ---- Overrides -------------------------------------------------------------

/** Checks `variantOverrides` from sources.json. Two kinds: merge Fingerprints, or split Entries out by URL. */
export function validateOverrides(overrides) {
  if (!Array.isArray(overrides)) throw new VariantsError('variantOverrides must be a list.');
  return overrides.map((override, i) => {
    const where = `variantOverrides[${i}]`;
    if (!override || typeof override.source !== 'string') throw new VariantsError(`${where} needs "source" (a Source slug).`);
    if (override.merge !== undefined) {
      if (typeof override.bundleID !== 'string' || !Array.isArray(override.merge) || override.merge.length < 2) {
        throw new VariantsError(`${where}: "merge" needs "bundleID" and at least two Fingerprints.`);
      }
      return { kind: 'merge', source: override.source, bundleID: override.bundleID, fingerprints: override.merge.map(String) };
    }
    if (override.split !== undefined) {
      if (!Array.isArray(override.split) || override.split.length === 0 || typeof override.as !== 'string' || !override.as.trim()) {
        throw new VariantsError(`${where}: "split" needs a list of download URLs and "as" (a short label).`);
      }
      return { kind: 'split', source: override.source, urls: new Set(override.split), label: override.as.trim() };
    }
    throw new VariantsError(`${where} must have "merge" or "split".`);
  });
}

// ---- Grouping --------------------------------------------------------------

/** Newest first by date (ties keep Aggregate Repo order); a repeated version+buildVersion keeps only the first. */
export function orderBuilds(builds) {
  const sorted = [...builds].sort((a, b) => b.time - a.time || a.order - b.order);
  const seen = new Set();
  const kept = [];
  const duplicates = [];
  for (const build of sorted) {
    const key = `${build.version ?? ''}\u0000${build.buildVersion ?? ''}`;
    if (seen.has(key)) duplicates.push(build);
    else {
      seen.add(key);
      kept.push(build);
    }
  }
  return { builds: kept, duplicates };
}

/**
 * Groups one Source's Entries into Apps and Variants, assigning Variant IDs from (and into) the registry.
 * Returns { apps: [{ bundleID, variants: [...] }], newVariants, unknownLibraries }.
 */
export function groupVariants(slug, entries, { facts, registry, config, overrides = [] }) {
  const { ignoredLibraries = [], makers = [] } = config;
  const sourceOverrides = overrides.filter((o) => o.source === slug);
  const sourceState = (registry.sources[slug] ??= {});
  const knownLibraries = new Set(registry.libraries);
  const unknownLibraries = new Set();
  const newVariants = [];

  // Apps by real bundle ID (the IPA wins over the JSON).
  const apps = new Map();
  entries.forEach((entry, order) => {
    const build = resolveEntry(entry, facts, order);
    if (!build.bundleID) return; // validation (ticket 07) reports Entries without any bundle ID
    if (!apps.has(build.bundleID)) apps.set(build.bundleID, []);
    apps.get(build.bundleID).push(build);
  });

  // Every ID this Source File already uses or has ever pinned, so no two apps share one.
  const usedIDs = new Set();
  for (const bundleID of apps.keys()) usedIDs.add(bundleID.toLowerCase());
  for (const appState of Object.values(sourceState)) {
    for (const variant of Object.values(appState.variants ?? {})) usedIDs.add(variant.id.toLowerCase());
  }

  const result = [];
  for (const [bundleID, builds] of apps) {
    const appState = (sourceState[bundleID] ??= { keeper: null, variants: {} });
    const merges = sourceOverrides.filter((o) => o.kind === 'merge' && o.bundleID === bundleID);
    const splits = sourceOverrides.filter((o) => o.kind === 'split');

    // 1. Group: verified builds by Fingerprint (after overrides), unverified ones by exact name.
    const groups = new Map();
    for (const build of builds) {
      let key;
      let fingerprint = null;
      const split = splits.find((o) => o.urls.has(build.url));
      if (split) {
        key = `split:${normalizeText(split.label) || 'variant'}`;
        fingerprint = { key, libraries: [], hasExtensions: false };
      } else if (build.verified) {
        fingerprint = fingerprintOf(build.facts, ignoredLibraries);
        for (const library of fingerprint.libraries) if (!knownLibraries.has(library)) unknownLibraries.add(library);
        const merge = merges.find((o) => o.fingerprints.includes(fingerprint.key));
        key = merge ? merge.fingerprints[0] : fingerprint.key;
      } else {
        key = `name:${build.name}`;
      }
      if (!groups.has(key)) groups.set(key, { key, verified: key.startsWith('name:') === false, fingerprint, builds: [] });
      groups.get(key).builds.push(build);
    }
    const ordered = [...groups.values()].map((group) => ({ ...group, ...orderBuilds(group.builds), size: group.builds.length }));
    const verifiedGroups = ordered.filter((g) => g.verified);

    // 2. Carry IDs over when the Fingerprint rules changed: a new group inherits the ID of the
    //    old, now-absent Variant that holds most of its Entries.
    const presentKeys = new Set(verifiedGroups.map((g) => g.key));
    for (const group of verifiedGroups) {
      if (appState.variants[group.key]) continue;
      const urls = new Set(group.builds.map((b) => b.url));
      let best = null;
      for (const [oldKey, old] of Object.entries(appState.variants)) {
        if (presentKeys.has(oldKey)) continue;
        const overlap = (old.entries ?? []).filter((url) => urls.has(url)).length;
        if (overlap > 0 && (!best || overlap > best.overlap)) best = { oldKey, overlap };
      }
      if (best) {
        appState.variants[group.key] = { ...appState.variants[best.oldKey] };
        delete appState.variants[best.oldKey];
        if (appState.keeper === best.oldKey) appState.keeper = group.key;
        presentKeys.add(group.key);
      }
    }

    // 3. The real-ID keeper: chosen once, when the App first has a verified Variant, then pinned forever.
    const bySizeThenDate = (a, b) => b.size - a.size || (b.builds[0]?.time ?? 0) - (a.builds[0]?.time ?? 0) || a.key.localeCompare(b.key);
    if (!appState.keeper && verifiedGroups.length > 0) {
      appState.keeper = [...verifiedGroups].sort(bySizeThenDate)[0].key;
      appState.variants[appState.keeper] ??= { id: bundleID, entries: [] };
      appState.variants[appState.keeper].id = bundleID;
    }
    // Before anything is verified, the biggest name group borrows the real ID (provisional).
    const provisionalKeeper = !appState.keeper && ordered.length > 0 ? [...ordered].sort(bySizeThenDate)[0].key : null;

    // 4. IDs: pinned ones are looked up; new verified Variants get a derived ID and are pinned;
    //    unverified groups get a provisional derived ID that is not stored.
    const variants = [];
    for (const group of ordered.sort((a, b) => (b.builds[0]?.time ?? 0) - (a.builds[0]?.time ?? 0) || a.key.localeCompare(b.key))) {
      let id;
      let pinned = false;
      if (group.verified) {
        const state = appState.variants[group.key];
        if (state?.id) id = state.id;
        else {
          id = uniqueID(`${bundleID}.${variantSuffix({ name: group.builds[0].name, realBundleID: bundleID, fingerprint: group.fingerprint, makers })}`, usedIDs);
          appState.variants[group.key] = { id, entries: [] };
          newVariants.push({ source: slug, bundleID, fingerprint: group.key, id, name: group.builds[0].name });
        }
        appState.variants[group.key].entries = [...new Set(group.builds.map((b) => b.url))].sort();
        pinned = true;
      } else if (group.key === provisionalKeeper) {
        id = bundleID;
      } else {
        // Provisional: computed from the name, never stored, and never clashing with pinned IDs.
        id = uniqueID(`${bundleID}.${variantSuffix({ name: group.builds[0].name, realBundleID: bundleID, makers })}`, usedIDs);
      }
      variants.push({
        key: group.key,
        id,
        pinned,
        verified: group.verified,
        keepsRealID: id === bundleID,
        fingerprint: group.fingerprint,
        builds: group.builds,
        duplicates: group.duplicates,
      });
    }
    result.push({ bundleID, variants });
  }

  for (const library of unknownLibraries) knownLibraries.add(library);
  registry.libraries = [...knownLibraries].sort();
  return { apps: result, newVariants, unknownLibraries: [...unknownLibraries].sort() };
}

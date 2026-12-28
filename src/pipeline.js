// The whole run, used by the CLI: collect → keep in the Entry archive → clean → inspect IPAs → classify → Variants → Source Files →
// index and report.
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync, statSync, rmSync, copyFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { aggregateCollector, cleanAggregate, includedEntries } from './aggregate.js';
import { feedCollectors } from './feed-collector.js';
import { collect, readUpstreams, writeUpstreams, UPSTREAMS_FILE } from './collect.js';
import { publishIcons } from './icons.js';
import { refreshAvatars, AVATARS_DIR } from './avatars.js';
import { loadTrust } from './trust.js';
import { loadSources, classifyEntries, orderedSources, feedSources } from './sources.js';
import { openArchive, readArchive, unlistedEntries, ENTRY_ARCHIVE_DIR } from './entry-archive.js';
import { openFactsStore, factsKey, markAndPrune, restoreArchived, factsVersionOf, STATUS, FACTS_VERSION, FACTS_DIR, ARCHIVE_DIR } from './facts-store.js';
import { createIpaReader } from './ipa-reader.js';
import { inspect, realClock, hostKey } from './inspector.js';
import { createHostRules } from './polite-fetch.js';
import { runPasses } from './passes.js';
import { tweakFilesPass } from './tweak-files.js';
import { settingsBundlesPass } from './settings-pass.js';
import { extensionTypesPass } from './extension-pass.js';
import { appIconsPass, openAppIcons } from './icon-pass.js';
import { readPassStore, writePassStore } from './pass-store.js';
import { lookUpApps, APP_STORE_FILE } from './app-store.js';
import { loadHostState, saveHostState, internetCheck, HOSTS_FILE } from './host-state.js';
import { loadRegistry, saveRegistry, groupVariants, validateOverrides, resolveEntry } from './variants.js';
import { buildSourceFile, cleanURL } from './source-file.js';
import { genresByBundleID } from './category.js';
import { buildIndex, renderReport } from './site.js';
import { writePage } from './page/write.js';
import { inPart, partName } from './seed-part.js';

export const STATE_DIR = '_state';
/** The public site inside the publish folder; Cloudflare serves only this folder, never `_state/`. */
export const SITE_DIR = 'site';
/** What the site used to hold at the publish folder root, before it moved into `site/`. */
const LEGACY_SITE_FILES = ['index.html', 'index.json', 'sources'];
export const REGISTRY_FILE = 'variants.json';
export { HOSTS_FILE };
/** The passes over distinct things many IPAs share (src/passes.js). Each step that builds one adds it here. */
export const PASSES = Object.freeze([
  tweakFilesPass,
  settingsBundlesPass,
  extensionTypesPass,
  appIconsPass,
]);
const ICONS_DIR = fileURLToPath(new URL('../icons', import.meta.url));

/**
 * The saved host state, loaded once so that Collect and inspection share it, and `save` to write it back.
 * `recheckHosts` forgets it first (e.g. on a new network).
 */
function openHostState(stateDir, recheckHosts) {
  const path = join(stateDir, HOSTS_FILE);
  const hostState = recheckHosts ? new Map() : loadHostState(path);
  return { hostState, save: () => saveHostState(path, hostState) };
}

/** What every Collector gets (src/collect.js). The Entry archive is read only when a Collector asks for its lines. */
function collectContext({ stateDir, ...ctx }) {
  let lines;
  const archive = {
    get lines() {
      return (lines ??= readArchive(join(stateDir, ENTRY_ARCHIVE_DIR)));
    },
  };
  return { ...ctx, archive };
}

/**
 * Reads the IPAs and then runs the passes over what they hold, sharing one set of host rules over `hosts`
 * (openHostState), which is saved afterwards. `unlimited` gives the passes no budget, as for the seed.
 * Returns the inspection summary, with `passes` and whatever stopped either of them early.
 */
async function inspectAndRunPasses(urls, { stateDir, config, fetch, hosts, store, readIpa, passes, unlimited = false, stopSignal, clock, log, onProgress, part, ...options }) {
  const { hostState } = hosts;
  const checkInternet = internetCheck(config.aggregateURL, { fetch, userAgent: config.ipaReads.userAgent });
  const rules = createHostRules({ config, hostState, clock, checkInternet, log });
  const shared = { config, readIpa, rules, stopSignal, clock, log, onProgress, part };
  try {
    let inspection;
    try {
      inspection = await inspect(urls, { ...shared, store, ...options });
    } finally {
      store.compact();
    }
    if (inspection.stoppedReason) return { ...inspection, passes: [] };
    const builds = urls.map((url) => ({ url, facts: store.facts.get(url) })).filter((build) => build.facts?.status === STATUS.OK);
    const ran = await runPasses(passes, { ...shared, builds, stateDir, unlimited });
    const unreachable = [...inspection.unreachableHosts, ...ran.passes.flatMap((pass) => pass.unreachableHosts)];
    // One row per skipped host, the first that gave up on it: each pass after that meets the host again.
    const skipped = new Map();
    for (const row of [inspection, ...ran.passes].flatMap((part) => part.skippedHosts)) {
      if (!skipped.has(row.host)) skipped.set(row.host, row);
    }
    return { ...inspection, unreachableHosts: unreachable, skippedHosts: [...skipped.values()], stoppedReason: ran.stoppedReason, passes: ran.passes };
  } finally {
    hosts.save();
  }
}

const writeJSON = (path, value) => writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);

/** Keeps the Aggregate Repo's raw file, as collected, at `path`. */
function saveRawAggregate(path, results) {
  const { text } = results.find((result) => result.input === 'aggregate') ?? {};
  if (text === undefined) return;
  mkdirSync(dirname(resolve(path)), { recursive: true });
  writeFileSync(path, text);
}

/** Every IPA URL, newest Entries first, so a limited budget reads what is new before old backlog. */
export function ipaURLs(entries) {
  const builds = entries.map((entry, order) => resolveEntry(entry, new Map(), order)).filter((b) => b.url);
  builds.sort((a, b) => b.time - a.time || a.order - b.order);
  return [...new Set(builds.map((b) => b.url))];
}

/** Counts JSON values the IPA corrected. */
export function countCorrections(entries, facts) {
  const counts = { minOSVersion: 0, size: 0, bundleID: 0, version: 0 };
  for (const entry of entries) {
    const build = resolveEntry(entry, facts);
    if (!build.facts) continue;
    const first = entry.versions?.[0] ?? {};
    const jsonMinOS = entry.minOSVersion ?? first.minOSVersion;
    if (build.facts.minOSVersion && jsonMinOS !== undefined && String(jsonMinOS) !== build.facts.minOSVersion) counts.minOSVersion += 1;
    const jsonSize = Number(entry.size ?? first.size);
    if (build.facts.size && jsonSize !== build.facts.size) counts.size += 1;
    if (build.facts.bundleID && build.jsonBundleID && build.jsonBundleID !== build.facts.bundleID) counts.bundleID += 1;
    const jsonVersion = entry.version ?? first.version;
    if (build.facts.version && jsonVersion !== undefined && String(jsonVersion) !== build.facts.version) counts.version += 1;
  }
  return counts;
}

/** How many Shared Bundle IDs the run report names. */
const TOP_SHARED = 20;

/**
 * The Shared Bundle IDs among the published apps (`{ source, bundleIdentifier, fingerprint }`): how many there are and
 * how many apps they cover, how many carry two or more different Fingerprints, and those in the most Source Files.
 */
export function countSharedBundleIDs(apps) {
  const byID = new Map(); // bundle ID → its Source Files, Fingerprints and number of apps
  for (const { source, bundleIdentifier, fingerprint } of apps) {
    let row = byID.get(bundleIdentifier);
    if (!row) byID.set(bundleIdentifier, (row = { sources: new Set(), fingerprints: new Set(), apps: 0 }));
    row.sources.add(source);
    if (fingerprint !== null) row.fingerprints.add(fingerprint);
    row.apps += 1;
  }
  const shared = [...byID].filter(([, row]) => row.sources.size > 1);
  return {
    count: shared.length,
    apps: shared.reduce((sum, [, row]) => sum + row.apps, 0),
    mixed: shared.filter(([, row]) => row.fingerprints.size > 1).length,
    top: shared
      .map(([bundleID, row]) => ({ bundleID, sources: row.sources.size, fingerprints: row.fingerprints.size }))
      .sort((a, b) => b.sources - a.sources || a.bundleID.localeCompare(b.bundleID))
      .slice(0, TOP_SHARED),
  };
}

function folderSize(path) {
  if (!existsSync(path)) return 0;
  let total = 0;
  for (const name of readdirSync(path)) {
    if (name === '.git') continue;
    const child = join(path, name);
    const stat = statSync(child);
    total += stat.isDirectory() ? folderSize(child) : stat.size;
  }
  return total;
}

/** Plain-text progress line: done / total · failed · paused hosts · time left. */
export function progressLine(p) {
  const eta = p.etaMs === null ? '…' : `${Math.ceil(p.etaMs / 60000)} min`;
  const paused = p.pausedHosts.length ? ` · paused: ${p.pausedHosts.join(', ')}` : '';
  const part = p.part ? ` (${partName(p.part)})` : '';
  return `${p.label ?? 'IPA reads'}${part} ${p.done}/${p.total} · failed ${p.failed}${paused} · about ${eta} left`;
}

/**
 * Inspection and the passes only (the seed run): every IPA and every key, no budget, state in `stateDir`. Only this run
 * reads `ok` records below the Facts version again.
 * With `part` (`{ index, count }`, a split seed) it reads only that part's IPAs and pass keys, and the totals cover
 * that part.
 * Returns the inspection summary.
 */
export async function runSeed({ config, stateDir, aggregateFile, fetch = globalThis.fetch, clock = realClock, stopSignal, hardSignal, log = () => {}, onProgress = () => {}, saveAggregate, recheckHosts = false, factsVersion = FACTS_VERSION, passes = PASSES, part, feeds = [], collectors = [aggregateCollector(), ...feedCollectors(feeds)] }) {
  const hosts = openHostState(stateDir, recheckHosts);
  const collected = await collect(collectors, collectContext({ stateDir, config, fetch, hostState: hosts.hostState, clock, log, aggregateFile }));
  if (saveAggregate) saveRawAggregate(saveAggregate, collected.results);
  const store = openFactsStore(join(stateDir, FACTS_DIR), { log });
  const readIpa = createIpaReader({ fetch, userAgent: config.ipaReads.userAgent, timeoutMs: config.ipaReads.timeoutMs, signal: hardSignal });
  // Every Entry the Entry archive holds is inspected too, as in runBuild. The seed only reads the archive.
  const unlisted = unlistedEntries(readArchive(join(stateDir, ENTRY_ARCHIVE_DIR)), collected.entries);
  const urls = ipaURLs(includedEntries([...collected.entries, ...unlisted], config.excludedOrigins));
  restoreArchived(store, openFactsStore(join(stateDir, ARCHIVE_DIR), { log }), urls);
  const progress = part ? (p) => onProgress({ ...p, part }) : onProgress;
  // The whole list goes in even for a part: the passes find their keys in the facts of every IPA.
  const inspection = await inspectAndRunPasses(urls, { stateDir, config, fetch, hosts, store, readIpa, passes, unlimited: true, budget: Infinity, upgrade: true, factsVersion, part, stopSignal, clock, log, onProgress: progress });
  const own = urls.filter((url) => inPart(url, part));
  return { ...inspection, ...(part && { part }), totals: factTotals(store.facts, own, { factsVersion }) };
}

/**
 * The newest last good read (upstreams.json) of the inputs that list any of `entries`, by the Entry archive's `from`:
 * the feeds in `feedSlugs`, and the Aggregate Repo where its last good read still listed the Entry. Null when none does.
 */
function newestRead(entries, { lines, upstreams, feedSlugs }) {
  let newest = null;
  for (const entry of entries) {
    const url = entry.downloadURL ?? entry.versions?.[0]?.downloadURL;
    const line = url && lines.get(factsKey(url));
    for (const input of Object.keys(line?.from ?? {})) {
      const date = upstreams[input]?.lastGoodRead;
      // An Entry the Aggregate Repo dropped keeps it in `from`, with an older `lastSeen`.
      const counts = input === 'aggregate' ? line.lastSeen >= date : input.startsWith('feed:') && feedSlugs.has(input.slice(5));
      if (counts && date && (!newest || date > newest)) newest = date;
    }
  }
  return newest;
}

/**
 * The full build into `out` (the publish work folder): the site in `out/site/`, state in `stateDir`, and
 * the files in `deployDir` (the hosting config, deploy/ on main) copied to the root of `out`.
 * Refuses to start when the site was published before but `stateDir` has no Variant registry.
 * Returns { index, report, run }.
 */
export async function runBuild({ config, out, stateDir = join(out, STATE_DIR), sourcesFile, trustFile = {}, variantOverrides = [], aggregateFile, deployDir = null, iconsDir = ICONS_DIR, budget = config.ipaReads.maxPerRun, fetch = globalThis.fetch, clock = realClock, stopSignal, hardSignal, log = () => {}, onProgress = () => {}, saveAggregate, recheckHosts = false, now = () => new Date(), factsVersion = FACTS_VERSION, passes = PASSES, feeds = [], collectors }) {
  const site = join(out, SITE_DIR);
  const registryPath = join(stateDir, REGISTRY_FILE);
  // An empty or wrong state folder would choose every published Variant ID afresh.
  if (existsSync(join(site, 'index.json')) && !existsSync(registryPath)) {
    throw new Error(`No ${REGISTRY_FILE} in ${stateDir}, but ${join(site, 'index.json')} shows the site was published before. Building now could change published Variant IDs, so nothing was done.`);
  }
  mkdirSync(stateDir, { recursive: true });

  // 1. Collect. The Aggregate Repo is checked against the last run, so a broken download never wipes the Sources.
  const previousIndexPath = [join(site, 'index.json'), join(out, 'index.json')].find((path) => existsSync(path)) ?? join(site, 'index.json');
  const previousIndex = existsSync(previousIndexPath) ? JSON.parse(readFileSync(previousIndexPath, 'utf8')) : null;
  const previousEntryCount = previousIndex?.aggregate?.entries ?? null;
  const hosts = openHostState(stateDir, recheckHosts);
  const upstreamsPath = join(stateDir, UPSTREAMS_FILE);
  const collected = await collect(collectors ?? [aggregateCollector({ previousEntryCount }), ...feedCollectors(feeds)], collectContext({ stateDir, config, fetch, hostState: hosts.hostState, clock, log, aggregateFile }), { saved: readUpstreams(upstreamsPath), date: now().toISOString().slice(0, 10) });
  // index.json and the report count what repo.json itself holds.
  const entryCount = collected.results.find((result) => result.input === 'aggregate')?.entries.length ?? 0;
  if (saveAggregate) saveRawAggregate(saveAggregate, collected.results);

  // 2. Sources.
  const sources = loadSources(sourcesFile);
  const trust = loadTrust(trustFile);
  const overrides = validateOverrides(variantOverrides);
  // Developer Sources published before are kept, so their Source Files never vanish.
  const knownDevelopers = (previousIndex?.sources ?? []).filter((s) => s.kind === 'developer');

  // 3. The Entry archive: every Entry ever listed is kept, and today's ones join it as they came. Today's go on in
  // repo.json's order and the ones no input lists any more after them, so ties between builds resolve as before.
  const entryArchive = openArchive(join(stateDir, ENTRY_ARCHIVE_DIR));
  const unlisted = entryArchive.recordListing(collected.entries, { date: now(), listings: collected.listings, unread: collected.failed.map((f) => f.input) });
  // Saved with the archive, so that a good read is never recorded without its Entries.
  writeUpstreams(upstreamsPath, collected.upstreams);
  // Both are cleaned with today's rules, and lose the excluded origins.
  const listed = cleanAggregate({ apps: collected.entries }, config).apps;
  const archiveOnly = cleanAggregate({ apps: unlisted }, config).apps;
  const known = [...listed, ...archiveOnly];

  // 4. IPA facts, within the per-run budget.
  const store = openFactsStore(join(stateDir, FACTS_DIR), { log });
  const factsArchive = openFactsStore(join(stateDir, ARCHIVE_DIR), { log });
  // The download URL of every Entry the build knows, unreadable ones included: their records are read and kept.
  const knownURLs = ipaURLs(known);
  // Before the reads, so that an IPA listed again is not downloaded again.
  const restored = restoreArchived(store, factsArchive, knownURLs);
  const readIpa = createIpaReader({ fetch, userAgent: config.ipaReads.userAgent, timeoutMs: config.ipaReads.timeoutMs, signal: hardSignal });
  const inspection = await inspectAndRunPasses(knownURLs, { stateDir, config, fetch, hosts, store, readIpa, passes, budget, factsVersion, stopSignal, clock, log, onProgress });
  if (inspection.stoppedReason === 'interrupted') {
    return { interrupted: true, inspection };
  }
  // Records no known Entry points to are marked, then archived after config.ipaReads.pruneAfterDays.
  const { pruneAfterDays } = config.ipaReads;
  const pruned = { ...markAndPrune(store.facts, knownURLs, { now: now().getTime(), pruneAfterDays, archive: factsArchive }), restored, pruneAfterDays };
  store.compact();

  // The App Store's details of each real bundle ID the IPAs hold, kept in the state. Only the genre (as a category)
  // and the screenshots are published. A failed lookup never stops the run.
  const appStorePath = join(stateDir, APP_STORE_FILE);
  const bundleIDs = knownURLs.map((url) => store.facts.get(url)?.bundleID).filter(Boolean);
  const lookup = await lookUpApps({ records: readPassStore(appStorePath), bundleIDs, config, fetch, clock, now, stopSignal, hardSignal, log });
  if (lookup.records.size) writePassStore(appStorePath, lookup.records);
  const storeScreenshots = new Map([...lookup.records].filter(([, record]) => record.status === 'ok').map(([bundleID, record]) => [bundleID, record.screenshotUrls]));
  if (stopSignal?.aborted) return { interrupted: true, inspection };

  // What is published: every listed Entry, and each one only the archive has while its IPA is not unreadable.
  const kept = archiveOnly.filter((entry) => resolveEntry(entry, store.facts).status !== STATUS.UNREADABLE);
  const keptURLs = new Set(kept.map((entry) => cleanURL(entry.downloadURL ?? entry.versions?.[0]?.downloadURL)));
  const sourceSlugOf = (entry) => entryArchive.lines.get(factsKey(entry.downloadURL ?? entry.versions?.[0]?.downloadURL))?.sourceSlug;
  const feedSlugs = new Set(feeds.map((feed) => feed.slug));
  const { bySlug, unknownOrigins, unknownFeeds, developers } = classifyEntries([...listed, ...kept], sources, { knownDevelopers, sourceSlugOf, feedSlugs });
  const publishedNames = new Map((previousIndex?.sources ?? []).map((s) => [s.slug, s.name]));
  // A feed that failed, or answered 304, gives no `meta`: its Source keeps the website published before.
  const previousWebsites = new Map(feeds.map(({ slug }) => [slug, join(site, 'sources', `${slug}.json`)])
    .filter(([slug, path]) => publishedNames.has(slug) && existsSync(path))
    .map(([slug, path]) => [slug, JSON.parse(readFileSync(path, 'utf8')).website]));
  const fed = feedSources(feeds, sources, { results: collected.results, previousNames: publishedNames, previousWebsites });

  // 5. Variants and Source Files. The site lives in `site/`; copies left at the root by older builds go.
  for (const name of LEGACY_SITE_FILES) rmSync(join(out, name), { recursive: true, force: true });
  // Rebuilt from nothing, so a Source removed from sources.json stops being published.
  rmSync(join(site, 'sources'), { recursive: true, force: true });
  mkdirSync(join(site, 'sources'), { recursive: true });
  const avatars = await refreshAvatars([...developers.values()], { dir: join(stateDir, AVATARS_DIR), fetch, userAgent: config.ipaReads.userAgent, delayMs: config.ipaReads.delayMs, clock, now, stopSignal, log });
  const icons = publishIcons(new Map([...sources.bySlug, ...fed, ...developers]), { iconsDir, site, baseURL: config.baseURL, avatars });
  const appIcons = openAppIcons({ stateDir, site, baseURL: config.baseURL });
  let ownIconApps = 0;
  // What the Facts Summary shows from the passes, as far as they have read. The other stores are only kept.
  const passStores = { tweakFiles: readPassStore(join(stateDir, tweakFilesPass.store)) };
  const registry = loadRegistry(registryPath);
  const records = [];
  const newVariants = [];
  const unknownLibraries = new Set();
  const dropped = [];
  const publishedApps = [];
  const fromArchive = [];
  const emptyFeeds = [];
  const unknownCategories = new Map();
  const genres = genresByBundleID([...listed, ...kept], store.facts, lookup.records);
  for (const source of orderedSources(sources, developers, fed)) {
    const { slug } = source;
    const entries = bySlug.get(slug) ?? [];
    if (fed.has(slug) && !entries.length) {
      emptyFeeds.push(slug);
      // Nothing to publish yet; a Source File already published stays.
      if (!publishedNames.has(slug)) continue;
    }
    const grouped = groupVariants(slug, entries, { facts: store.facts, registry, config, overrides });
    newVariants.push(...grouped.newVariants);
    grouped.unknownLibraries.forEach((name) => unknownLibraries.add(name));
    const { file, stats, dropped: left, ownIcons, published, unknownCategories: unknown } = buildSourceFile(source, grouped, { config, facts: store.facts, iconURL: icons.get(slug)?.url, iconTint: icons.get(slug)?.tint, appIcon: appIcons.urlFor, appTint: appIcons.tintFor, passStores, genres, storeScreenshots });
    for (const value of unknown) unknownCategories.set(value, (unknownCategories.get(value) ?? 0) + 1);
    appIcons.publish(ownIcons);
    ownIconApps += ownIcons.length;
    const archived = file.apps.flatMap((app) => app.versions).filter((version) => keptURLs.has(version.downloadURL)).length;
    if (archived > 0) fromArchive.push({ slug, count: archived });
    publishedApps.push(...published.map((app) => ({ ...app, source: slug })));
    dropped.push(...left.map((d) => ({ ...d, source: slug })));
    writeJSON(join(site, 'sources', `${slug}.json`), file);
    records.push({ slug, name: source.name, kind: source.kind, url: file.sourceURL, ...stats, ...trust.of(slug, source.kind), icon: icons.get(slug)?.path ?? null, lastRead: newestRead(entries, { lines: entryArchive.lines, upstreams: collected.upstreams, feedSlugs }) });
  }
  saveRegistry(registryPath, registry);

  // 6. index.json, index.html and the report.
  const generatedAt = now().toISOString();
  const index = buildIndex({ generatedAt, entryCount, sources: records });
  writeJSON(join(site, 'index.json'), index);
  await writePage(site, index);
  if (deployDir) {
    for (const name of readdirSync(deployDir)) copyFileSync(join(deployDir, name), join(out, name));
  }
  const run = {
    generatedAt,
    entryCount,
    sources: records,
    ownIcons: ownIconApps,
    sharedBundleIDs: countSharedBundleIDs(publishedApps),
    unclassified: bySlug.get('unclassified')?.length ?? 0,
    fromArchive,
    emptyFeeds,
    failedInputs: collected.failed,
    skippedVersions: collected.results.flatMap(({ input, skipped }) => (skipped?.length ? [{ input, skipped }] : [])),
    unknownFeeds: [...unknownFeeds],
    developerSources: {
      total: developers.size,
      added: [...developers.values()].filter((d) => !knownDevelopers.some((k) => k.slug === d.slug)).map((d) => d.name).sort((a, b) => a.localeCompare(b)),
    },
    inspection,
    pruned,
    appStore: lookup.stats,
    corrections: countCorrections(known, store.facts),
    unknownOrigins: [...unknownOrigins.entries()].sort((a, b) => b[1] - a[1]),
    unknownLibraries: [...unknownLibraries].sort(),
    newVariants,
    dropped,
    unknownCategories: [...unknownCategories].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])),
    unknownTrustSlugs: trust.unknownSlugs(records.map((r) => r.slug)),
    unratedSlugs: records.filter((r) => r.kind !== 'developer' && !trust.rated(r.slug)).map((r) => r.slug).sort(),
    repoSizeBytes: folderSize(out),
  };
  return { index, report: renderReport(run), run };
}

/**
 * Where every IPA URL stands in the facts store: ok (with the damaged zips and unchecked IPAs listed), failed (waiting
 * for a retry), unreadable (waiting for the weekly recheck) and never tried, overall and per host. `outdated` counts
 * the ok records below the Facts version.
 */
export function factTotals(facts, urls, { factsVersion = FACTS_VERSION } = {}) {
  const totals = { urls: urls.length, ok: 0, damaged: [], unchecked: [], failed: 0, unreadable: 0, neverTried: 0, outdated: 0, factsVersion, problems: [], byHost: {} };
  for (const url of urls) {
    const record = facts.get(url);
    const status = record?.status ?? 'neverTried';
    totals[status] += 1;
    if (record?.damaged) totals.damaged.push({ url, damaged: record.damaged });
    if (record?.unchecked) totals.unchecked.push({ url, unchecked: record.unchecked });
    if (record && status !== STATUS.OK) totals.problems.push({ url, status, reason: record.reason, tries: record.tries, nextTryAt: record.nextTryAt ?? null });
    const row = (totals.byHost[hostKey(url)] ??= { ok: 0, failed: 0, unreadable: 0, neverTried: 0, outdated: 0 });
    row[status] += 1;
    if (status === STATUS.OK && factsVersionOf(record) < factsVersion) {
      totals.outdated += 1;
      row.outdated += 1;
    }
  }
  return totals;
}

/** IPA URLs of `entries` that the facts store has never attempted. */
export function neverAttempted(entries, facts) {
  return ipaURLs(entries).filter((url) => !facts.has(url));
}

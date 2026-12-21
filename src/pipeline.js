// The whole run, used by the CLI: fetch → clean → classify → inspect IPAs → Variants → Source Files → index and report.
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fetchAggregate, checkSanity, cleanAggregate } from './aggregate.js';
import { loadSources, classifyEntries } from './sources.js';
import { openFactsStore, STATUS } from './facts-store.js';
import { createIpaReader } from './ipa-reader.js';
import { inspect, realClock } from './inspector.js';
import { loadRegistry, saveRegistry, groupVariants, validateOverrides, resolveEntry } from './variants.js';
import { buildSourceFile } from './source-file.js';
import { buildIndex, renderIndexHTML, renderReport } from './site.js';

export const STATE_DIR = '_state';
export const FACTS_FILE = 'ipa-facts.jsonl';
export const REGISTRY_FILE = 'variants.json';

const writeJSON = (path, value) => writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);

/** Reads the Aggregate Repo from a local file or downloads it. Returns { data, text }. */
export async function loadAggregate({ config, aggregateFile, fetch }) {
  if (aggregateFile) {
    const text = readFileSync(aggregateFile, 'utf8');
    return { data: JSON.parse(text), text };
  }
  return fetchAggregate(config.aggregateURL, { fetch, userAgent: config.ipaReads.userAgent });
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
    if (build.jsonBundleID && build.jsonBundleID !== build.facts.bundleID) counts.bundleID += 1;
    const jsonVersion = entry.version ?? first.version;
    if (build.facts.version && jsonVersion !== undefined && String(jsonVersion) !== build.facts.version) counts.version += 1;
  }
  return counts;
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
  return `IPA reads ${p.done}/${p.total} · failed ${p.failed}${paused} · about ${eta} left`;
}

/**
 * Inspection only (the seed run): every IPA, no budget, state in `stateDir`.
 * Returns the inspection summary.
 */
export async function runSeed({ config, stateDir, aggregateFile, fetch = globalThis.fetch, clock = realClock, stopSignal, hardSignal, log = () => {}, onProgress = () => {}, saveAggregate }) {
  const { data, text } = await loadAggregate({ config, aggregateFile, fetch });
  checkSanity(data, { minEntryRatio: config.minEntryRatio });
  if (saveAggregate) {
    mkdirSync(dirname(resolve(saveAggregate)), { recursive: true });
    writeFileSync(saveAggregate, text);
  }
  const store = openFactsStore(join(stateDir, FACTS_FILE));
  const readIpa = createIpaReader({ fetch, userAgent: config.ipaReads.userAgent, timeoutMs: config.ipaReads.timeoutMs, signal: hardSignal });
  try {
    return await inspect(ipaURLs(data.apps), { store, readIpa, config, budget: Infinity, stopSignal, clock, log, onProgress });
  } finally {
    store.compact();
  }
}

/**
 * The full build into `out` (the publish work folder). Returns { index, report, run }.
 */
export async function runBuild({ config, out, sourcesFile, aggregateFile, budget = config.ipaReads.maxPerRun, fetch = globalThis.fetch, clock = realClock, stopSignal, hardSignal, log = () => {}, onProgress = () => {}, saveAggregate, now = () => new Date() }) {
  const stateDir = join(out, STATE_DIR);
  mkdirSync(join(out, 'sources'), { recursive: true });
  mkdirSync(stateDir, { recursive: true });

  // 1. The Aggregate Repo, checked against the last run so a broken download never wipes the Sources.
  const previousIndexPath = join(out, 'index.json');
  const previousEntryCount = existsSync(previousIndexPath) ? JSON.parse(readFileSync(previousIndexPath, 'utf8')).aggregate?.entries ?? null : null;
  const { data, text } = await loadAggregate({ config, aggregateFile, fetch });
  const { entryCount } = checkSanity(data, { previousEntryCount, minEntryRatio: config.minEntryRatio });
  if (saveAggregate) {
    mkdirSync(dirname(resolve(saveAggregate)), { recursive: true });
    writeFileSync(saveAggregate, text);
  }
  const aggregate = cleanAggregate(data, config);

  // 2. Sources.
  const sources = loadSources(sourcesFile);
  const overrides = validateOverrides(sources.variantOverrides);
  const { bySlug, unknownOrigins } = classifyEntries(aggregate.apps, sources);

  // 3. IPA facts, within the per-run budget.
  const store = openFactsStore(join(stateDir, FACTS_FILE));
  const readIpa = createIpaReader({ fetch, userAgent: config.ipaReads.userAgent, timeoutMs: config.ipaReads.timeoutMs, signal: hardSignal });
  let inspection;
  try {
    inspection = await inspect(ipaURLs(aggregate.apps), { store, readIpa, config, budget, stopSignal, clock, log, onProgress });
  } finally {
    store.compact();
  }
  if (inspection.stoppedReason === 'interrupted') {
    return { interrupted: true, inspection };
  }

  // 4. Variants and Source Files.
  const registryPath = join(stateDir, REGISTRY_FILE);
  const registry = loadRegistry(registryPath);
  const records = [];
  const newVariants = [];
  const unknownLibraries = new Set();
  const dropped = [];
  for (const [slug, source] of sources.bySlug) {
    const entries = bySlug.get(slug) ?? [];
    const grouped = groupVariants(slug, entries, { facts: store.facts, registry, config, overrides });
    newVariants.push(...grouped.newVariants);
    grouped.unknownLibraries.forEach((name) => unknownLibraries.add(name));
    const { file, stats, dropped: left } = buildSourceFile(source, grouped, { aggregate, config, facts: store.facts });
    dropped.push(...left.map((d) => ({ ...d, source: slug })));
    writeJSON(join(out, 'sources', `${slug}.json`), file);
    records.push({ slug, name: source.name, kind: source.kind, url: file.sourceURL, ...stats });
  }
  saveRegistry(registryPath, registry);

  // 5. index.json, index.html and the report.
  const generatedAt = now().toISOString();
  const index = buildIndex({ generatedAt, aggregateURL: config.aggregateURL, entryCount, sources: records });
  writeJSON(join(out, 'index.json'), index);
  writeFileSync(join(out, 'index.html'), renderIndexHTML(index));
  const run = {
    generatedAt,
    entryCount,
    sources: records,
    unclassified: bySlug.get('unclassified')?.length ?? 0,
    inspection,
    corrections: countCorrections(aggregate.apps, store.facts),
    unknownOrigins: [...unknownOrigins.entries()].sort((a, b) => b[1] - a[1]),
    unknownLibraries: [...unknownLibraries].sort(),
    newVariants,
    dropped,
    repoSizeBytes: folderSize(out),
  };
  return { index, report: renderReport(run), run };
}

/** URLs in the Aggregate Repo that the facts store has never attempted. */
export function neverAttempted(entries, facts) {
  return ipaURLs(entries).filter((url) => !facts.has(url));
}

/** Combines two facts maps: an `ok` record wins, otherwise the more recent attempt. */
export function mergeFacts(base, incoming) {
  const merged = new Map(base);
  const when = (r) => Date.parse(r.checkedAt ?? r.lastTriedAt ?? '') || 0;
  for (const [url, record] of incoming) {
    const current = merged.get(url);
    if (!current) merged.set(url, record);
    else if (current.status === STATUS.OK && record.status !== STATUS.OK) continue;
    else if (record.status === STATUS.OK && current.status !== STATUS.OK) merged.set(url, record);
    else if (when(record) >= when(current)) merged.set(url, record);
  }
  return merged;
}

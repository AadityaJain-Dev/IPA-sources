// The one list of state files (spec "Outputs"): what each is called, how two writers' copies are merged and whether
// the seed commands move it. A step that adds a store adds its row here.
//
// A merge rule takes paths: `base` (the copy the writer started from), `ours` (the writer's copy), `theirs` (the
// remote's copy) and `out`, where it writes the result. A path with no file means "no file". With no `base`, the
// writers' copies are simply combined. State is internal: no rule logs a file or puts its contents in an error.
import { copyFileSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { readFactsFile, compactFactsFile, pickRecord, FactsMap, FACTS_DIR, ARCHIVE_DIR, LEGACY_FACTS_FILE } from './facts-store.js';
import { loadRegistry, saveRegistry } from './variants.js';
import { readPassStore, writePassStore, pickPassRecord, isJSONStore } from './pass-store.js';
import { readArchiveFile, writeArchiveFile, mergeArchives, ENTRY_ARCHIVE_DIR } from './entry-archive.js';
import { readUpstreams, writeUpstreams, mergeUpstreams, UPSTREAMS_FILE } from './collect.js';

export class PinConflictError extends Error {}

const BOTH_WAYS = Object.freeze({ download: true, upload: true });

/**
 * The rows of one pass store (src/passes.js), e.g. 'tweak-files.jsonl'. With `folder`, the pass also keeps files in
 * the folder named after the store ('app-icons.json' → 'app-icons/'); each record names its own in `file`. The folder
 * comes first, so that it is merged while both copies of the index are still as their writers left them.
 */
export function passStoreRows(path, { folder = false } = {}) {
  const store = { path, rule: 'newer', seed: BOTH_WAYS };
  return folder ? [{ path: `${path.replace(/\.jsonl?$/, '')}/`, rule: 'follows', index: path, seed: BOTH_WAYS }, store] : [store];
}

/** `path` ending in `/` is a folder, merged file by file. `seed`: whether `seed` commands bring it down and send it up. */
export const STATE_FILES = Object.freeze([
  { path: `${FACTS_DIR}/`, rule: 'facts', seed: { download: true, upload: true } },
  // The facts store's old single file. A writer only ever removes it, after moving its records into the folder.
  { path: LEGACY_FACTS_FILE, rule: 'retired', seed: { download: false, upload: false } },
  { path: `${ARCHIVE_DIR}/`, rule: 'facts', seed: { download: true, upload: true } },
  { path: 'variants.json', rule: 'registry', seed: { download: false, upload: false } },
  // The Entry archive, not the facts archive above. The seed inspects its Entries' IPAs, so it travels like the facts.
  { path: `${ENTRY_ARCHIVE_DIR}/`, rule: 'entries', seed: { download: true, upload: true } },
  // hosts.json and avatars describe the network GitHub Actions runs on, so they never reach a local machine.
  { path: 'hosts.json', rule: 'ours', seed: { download: false, upload: false } },
  { path: 'avatars/', rule: 'ours', seed: { download: false, upload: false } },
  // Edited by hand on the remote; the build only reads it.
  { path: 'bridges.json', rule: 'theirs', seed: { download: true, upload: false } },
  // Each input's last good read (collect.js). Only the daily build reads and writes it.
  { path: UPSTREAMS_FILE, rule: 'upstreams', seed: { download: false, upload: false } },
  // One `...passStoreRows(…)` per pass, added by the step that builds it.
  ...passStoreRows('tweak-files.jsonl'),
  ...passStoreRows('settings-bundles.jsonl'),
  ...passStoreRows('extension-types.json'),
  ...passStoreRows('app-icons.json', { folder: true }),
  // The App Store lookup's records (app-store.js), in a pass store's shape and merged like one.
  ...passStoreRows('app-store.jsonl'),
]);

function copyOrRemove(from, to) {
  if (existsSync(from)) copyFileSync(from, to);
  else rmSync(to, { force: true });
}

/**
 * The value one key ends up with, given what each side has (undefined = absent): a side that left it as `base`
 * had it gives way to the other, so changes and removals both survive; `both` decides when both changed it.
 */
function threeWay(base, ours, theirs, both) {
  if (isDeepStrictEqual(ours, base)) return theirs;
  if (isDeepStrictEqual(theirs, base)) return ours;
  return both(ours, theirs);
}

const keysOf = (...objects) => new Set(objects.flatMap((object) => Object.keys(object ?? {})));

function mergeFactsFiles({ base, ours, theirs, out }) {
  const [b, o, t] = [base, ours, theirs].map((path) => readFactsFile(path ?? ''));
  const merged = new FactsMap();
  for (const key of new Set([...o.keys(), ...t.keys()])) {
    const record = threeWay(b.get(key), o.get(key), t.get(key), (mine, remote) => (mine && remote ? pickRecord(remote, mine) : mine ?? remote));
    if (record) merged.set(record.url, record);
  }
  compactFactsFile(out, merged);
}

/** The union of both copies: the Entry archive never loses a line. `ours` wins a tie, but not on `sourceSlug`. */
function mergeEntryFiles({ ours, theirs, out }) {
  const [o, t] = [ours, theirs].map((path) => readArchiveFile(path ?? ''));
  writeArchiveFile(out, mergeArchives(t, o));
}

function readRegistry(path) {
  try {
    return loadRegistry(path ?? '');
  } catch {
    // The parser's own message quotes the file, so it is not passed on.
    throw new Error('A copy of variants.json cannot be read as a Variant registry.');
  }
}

/** One Variant: the remote's pin wins; the Entry list comes from whichever side changed it. */
function mergeVariant(base, ours, theirs) {
  if (ours && theirs) {
    const entries = threeWay(base?.entries, ours.entries, theirs.entries, (mine) => mine);
    return { ...theirs, entries };
  }
  // Removed on one side (a Variant carried over to a new Fingerprint) and its pin untouched on the other: removed.
  const kept = ours ?? theirs;
  return base && kept && base.id === kept.id ? undefined : kept;
}

/** Two new Variants of one Source, one from each writer, may not end up with the same ID. */
function sameNewID(base, ours, theirs) {
  const added = (mine, other) =>
    Object.entries(mine ?? {}).flatMap(([bundleID, app]) =>
      Object.entries(app.variants ?? {})
        .filter(([key]) => !base?.[bundleID]?.variants?.[key] && !other?.[bundleID]?.variants?.[key])
        .map(([, variant]) => String(variant.id).toLowerCase()));
  const remote = new Set(added(theirs, ours));
  return added(ours, theirs).some((id) => remote.has(id));
}

/** Union by key with the remote's pin winning; throws when that would change a pin `ours` holds, and so has used. */
function mergeRegistries({ base, ours, theirs, out }) {
  const [b, o, t] = [base, ours, theirs].map(readRegistry);
  const merged = { ...t, ...o, libraries: [...new Set([...o.libraries, ...t.libraries])].sort(), sources: {} };
  const conflict = (slug, what) => {
    throw new PinConflictError(`The Variant registry changed while this run was using it (Source "${slug}": ${what}). Nothing was pushed; run again.`);
  };

  for (const slug of keysOf(o.sources, t.sources)) {
    const source = (merged.sources[slug] = {});
    for (const bundleID of keysOf(o.sources[slug], t.sources[slug])) {
      const [baseApp, ourApp, theirApp] = [b, o, t].map((registry) => registry.sources[slug]?.[bundleID]);
      const variants = {};
      for (const key of keysOf(ourApp?.variants, theirApp?.variants)) {
        const variant = mergeVariant(baseApp?.variants?.[key], ourApp?.variants?.[key], theirApp?.variants?.[key]);
        const used = ourApp?.variants?.[key];
        if (used && variant?.id !== used.id) conflict(slug, `a Variant ID of ${bundleID}`);
        if (variant) variants[key] = variant;
      }
      const keeper = threeWay(baseApp?.keeper ?? null, ourApp?.keeper ?? null, theirApp?.keeper ?? null, (mine, remote) => remote);
      if (ourApp?.keeper && keeper !== ourApp.keeper) conflict(slug, `which Variant keeps the real ID ${bundleID}`);
      source[bundleID] = { keeper, variants };
    }
    if (sameNewID(b.sources[slug], o.sources[slug], t.sources[slug])) conflict(slug, 'two new Variants got one ID');
  }
  saveRegistry(out, merged);
}

/** Union by key; of a record both writers changed, `pickPassRecord` keeps one (the newer read). */
function mergePassStores({ base, ours, theirs, out }) {
  const [b, o, t] = [base, ours, theirs].map((path) => readPassStore(path ?? ''));
  const merged = new Map();
  for (const key of new Set([...o.keys(), ...t.keys()])) {
    const record = threeWay(b.get(key), o.get(key), t.get(key), (mine, remote) => (mine && remote ? pickPassRecord(remote, mine) : mine ?? remote));
    if (record) merged.set(key, record);
  }
  const json = [ours, theirs, base].some((path) => path && existsSync(path) && isJSONStore(readFileSync(path, 'utf8')));
  writePassStore(out, merged, { json });
}

/** Per input, the newer good read. */
function mergeUpstreamFiles({ ours, theirs, out }) {
  const merged = mergeUpstreams(...[ours, theirs].map((path) => readUpstreams(path ?? '')));
  if (Object.keys(merged).length) writeUpstreams(out, merged);
  else rmSync(out, { force: true });
}

/** The index of the folder that holds `path`: the file named after the folder, beside it. */
function indexBeside(path) {
  const folder = dirname(path);
  const json = join(dirname(folder), `${basename(folder)}.json`);
  return existsSync(json) ? json : `${json}l`;
}

/**
 * One file of a pass's folder: with two copies, the one whose index record naming it was read later. `name` and
 * `indexes` are for copies that do not lie in their folder, as during a push.
 */
function followIndex({ ours, theirs, out, name = basename(out), indexes }) {
  const [mine, remote] = [ours, theirs].map((path) => (path && existsSync(path) ? path : null));
  if (!mine || !remote) return copyOrRemove(mine ?? remote ?? '', out);
  // Two equal copies, the usual case in a seed merge, need no index: reading it for every file would take minutes.
  if (readFileSync(mine).equals(readFileSync(remote))) return mine === out || remote === out ? undefined : copyFileSync(mine, out);
  const [ourRecord, theirRecord] = [indexes?.ours ?? indexBeside(mine), indexes?.theirs ?? indexBeside(remote)].map((path) =>
    [...readPassStore(path ?? '').values()].find((record) => record.file === name));
  const oursWins = ourRecord && (!theirRecord || pickPassRecord(theirRecord, ourRecord) === ourRecord);
  // `out` may be one of the copies.
  const from = oursWins ? mine : remote;
  if (from !== out) copyFileSync(from, out);
}

export const MERGE_RULES = Object.freeze({
  facts: mergeFactsFiles,
  newer: mergePassStores,
  follows: followIndex,
  entries: mergeEntryFiles,
  registry: mergeRegistries,
  upstreams: mergeUpstreamFiles,
  ours: ({ ours, out }) => copyOrRemove(ours ?? '', out),
  theirs: ({ theirs, out }) => copyOrRemove(theirs ?? '', out),
  // A retired file another writer changed stays, so its records are reported as left over, not dropped.
  retired: ({ theirs, out }) => copyOrRemove(theirs ?? '', out),
});

// The one list of state files (spec "Outputs"): what each is called, how two writers' copies are merged and whether
// the seed commands move it. A step that adds a store adds its row here.
//
// A merge rule takes paths: `base` (the copy the writer started from), `ours` (the writer's copy), `theirs` (the
// remote's copy) and `out`, where it writes the result. A path with no file means "no file". With no `base`, the
// writers' copies are simply combined. State is internal: no rule logs a file or puts its contents in an error.
import { copyFileSync, existsSync, rmSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { readFactsFile, compactFactsFile, pickRecord, FactsMap, FACTS_DIR, ARCHIVE_DIR, LEGACY_FACTS_FILE } from './facts-store.js';
import { loadRegistry, saveRegistry } from './variants.js';
import { readArchiveFile, writeArchiveFile, mergeArchives, ENTRY_ARCHIVE_DIR } from './entry-archive.js';

export class PinConflictError extends Error {}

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

export const MERGE_RULES = Object.freeze({
  facts: mergeFactsFiles,
  entries: mergeEntryFiles,
  registry: mergeRegistries,
  ours: ({ ours, out }) => copyOrRemove(ours ?? '', out),
  theirs: ({ theirs, out }) => copyOrRemove(theirs ?? '', out),
  // A retired file another writer changed stays, so its records are reported as left over, not dropped.
  retired: ({ theirs, out }) => copyOrRemove(theirs ?? '', out),
});

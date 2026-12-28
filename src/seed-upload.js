// The seed commands' side of the Backend (spec "Local seed run"): `seed-download` (and the start of every `seed`)
// merges the Backend's state into the local state folder, `seed-upload` merges the local results into the Backend and
// pushes. Both go through a clone of the Backend (.cache/backend, or the user's own one, BACKEND_DIR) and move only
// the state files STATE_FILES names.
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pullState, pushState, restoreClone, checkOwnClone } from './backend.js';
import { STATE_FILES, MERGE_RULES } from './state-files.js';
import { readFacts, migrateFacts, legacyFileOf, FACTS_DIR } from './facts-store.js';
import { neverAttempted, REGISTRY_FILE } from './pipeline.js';
import { includedEntries } from './aggregate.js';
import { readArchive, unlistedEntries, ENTRY_ARCHIVE_DIR } from './entry-archive.js';
import { inPart, partName, partFlag } from './seed-part.js';

export class SeedUploadError extends Error {}

/** How long each git call may take: the first clone brings the whole Backend down. */
export const BACKEND_TIMEOUT_MS = 5 * 60_000;

/**
 * Runs `work(log)` with the Backend's name and URL taken out of everything it logs or throws: git quotes both in
 * its errors, and the name is secret.
 */
function unnamed(backend, log, work) {
  const name = new RegExp(backend.repo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
  const hide = (text) => String(text).replaceAll(backend.url, '<Backend>').replace(name, '<BACKEND_REPO>');
  try {
    return work((message) => log(hide(message)));
  } catch (error) {
    error.message = hide(error.message);
    throw error;
  }
}

/** The files one state file stands for: itself, or what either folder holds under it. */
function filesOf(path, folders) {
  if (!path.endsWith('/')) return [path];
  const names = folders.flatMap((folder) => (existsSync(join(folder, path)) ? readdirSync(join(folder, path)) : []));
  return [...new Set(names)].filter((name) => !name.endsWith('.tmp')).map((name) => `${path}${name}`);
}

/**
 * Merges every state file the seed moves in `direction` by its rule, and writes the results into `target`: the local
 * state folder for 'download', the Backend's clone for 'upload'. The Backend's copy stands as the rule's own, so of
 * two records of one read its copy, with the daily build's `missingSince`, is kept. A `theirs` file is the Backend's.
 */
function mergeStateFiles({ backendDir, stateDir, direction, target }) {
  for (const { path, rule, seed } of STATE_FILES) {
    if (!seed[direction]) continue;
    for (const file of filesOf(path, [backendDir, stateDir])) {
      const remote = join(backendDir, file);
      const local = join(stateDir, file);
      if (rule !== 'theirs' && !existsSync(remote) && !existsSync(local)) continue;
      const sides = rule === 'theirs' ? { ours: local, theirs: remote } : { ours: remote, theirs: local };
      mkdirSync(dirname(join(target, file)), { recursive: true });
      MERGE_RULES[rule]({ ...sides, out: join(target, file) });
    }
  }
}

/** Stops, before any network call, when the user's own clone (BACKEND_DIR) cannot be used (see `checkOwnClone`). */
export function checkBackendDir({ backend, backendDir, env = {}, timeoutMs = BACKEND_TIMEOUT_MS }) {
  unnamed(backend, () => {}, () => checkOwnClone({ dir: backendDir, remoteURL: backend.url, repo: backend.repo, env, timeoutMs }));
}

/**
 * Brings the clone up to date and runs `work` on it. A Backend still holding the old single facts file gets it moved
 * into the folder. A clone of the user's own is left holding only what was committed and pushed.
 */
function withBackendClone({ backend, backendDir, env, timeoutMs, log }, work) {
  const own = backend.dir !== undefined;
  pullState({ remoteURL: backend.url, dir: backendDir, env, timeoutMs, ...(own && { ownCloneOf: backend.repo }) });
  try {
    migrateFacts(join(backendDir, FACTS_DIR), { log });
    return work();
  } finally {
    if (own) restoreClone({ dir: backendDir, env, timeoutMs });
  }
}

/**
 * Merges the Backend into the local state folder (by record: an `ok` one wins, otherwise the newer attempt), so a
 * seed started on one computer continues on another. Never pushes anything.
 * Options: backend ({ repo, url }, see `loadBackend`), backendDir (its clone), stateDir, log, warn, env (extra git
 * environment), timeoutMs. Returns { downloaded, records }: the IPA records the Backend holds and the local store
 * now holds.
 */
export function seedDownload({ backend, backendDir, stateDir, log = () => {}, warn = log, env = {}, timeoutMs = BACKEND_TIMEOUT_MS }) {
  return unnamed(backend, warn, (warning) => withBackendClone({ backend, backendDir, env, timeoutMs, log: warning }, () => {
    const published = readFacts(join(backendDir, FACTS_DIR));
    mkdirSync(stateDir, { recursive: true });
    const store = join(stateDir, FACTS_DIR);
    migrateFacts(store, { log: warning });
    mergeStateFiles({ backendDir, stateDir, direction: 'download', target: stateDir });
    const records = readFacts(store).size;
    if (published.size) log(`Merged ${published.size} IPA records from the Backend (now ${records}).`);
    return { downloaded: published.size, records };
  }));
}

/**
 * The first step of every `seed`, so no IPA the Backend already has a record for is read again. Never stops the
 * seed: if the Backend cannot be reached it says so and the seed continues from the local store.
 * Returns { merged, records }.
 */
export function mergeBackendState({ log = () => {}, download = seedDownload, timeoutMs = BACKEND_TIMEOUT_MS, ...options }) {
  try {
    const { downloaded, records } = download({ ...options, timeoutMs, log, warn: log });
    if (!downloaded) log('The Backend has no IPA records yet; seeding from the local store.');
    return { merged: downloaded > 0, records };
  } catch (error) {
    const local = readFacts(join(options.stateDir, FACTS_DIR)).size;
    log(`Could not merge IPA records from the Backend (${error.message}); ${local === 0 ? 'the local store is empty, starting from scratch' : 'continuing from the local store'}.`);
    return { merged: false, records: null };
  }
}

/**
 * Merges the local seed results into the Backend and pushes it.
 * Options: as `seedDownload`, and aggregateFile (the repo.json the seed saved), excludedOrigins, force, part (a split
 * seed's `{ index, count }`: only that part's IPAs must have been attempted; everything local is uploaded).
 * Returns { records, pushed }.
 */
export function seedUpload({ backend, backendDir, stateDir, aggregateFile, excludedOrigins = [], force = false, part, log = () => {}, env = {}, timeoutMs = BACKEND_TIMEOUT_MS }) {
  const store = join(stateDir, FACTS_DIR);
  const oldStore = legacyFileOf(store);
  if (existsSync(oldStore)) {
    if (!existsSync(store)) throw new SeedUploadError(`${oldStore} is the facts store in its old single-file form. Run "npm run seed" once first; it moves it into ${store}.`);
    migrateFacts(store, { log }); // only reports the old file as left over
  }
  const seedFacts = readFacts(store);
  if (seedFacts.size === 0) throw new SeedUploadError(`Nothing to upload: ${store} is empty or missing. Run "npm run seed" first.`);
  if (!existsSync(aggregateFile)) throw new SeedUploadError(`${aggregateFile} is missing. Run "npm run seed" first.`);
  // What the seed inspects: repo.json's Entries and the ones only the Entry archive has.
  const listed = JSON.parse(readFileSync(aggregateFile, 'utf8')).apps ?? [];
  const entries = includedEntries([...listed, ...unlistedEntries(readArchive(join(stateDir, ENTRY_ARCHIVE_DIR)), listed)], excludedOrigins);
  const missing = neverAttempted(entries, seedFacts).filter((url) => inPart(url, part)).length;
  if (missing > 0 && !force) {
    throw new SeedUploadError(part
      ? `${missing} IPAs of ${partName(part)} were never attempted. Run "npm run seed -- ${partFlag(part)}" again to finish, or pass --force to upload anyway.`
      : `${missing} IPAs were never attempted. Run "npm run seed" again to finish (after a split seed, give the upload the same --part), or pass --force to upload anyway.`);
  }

  return unnamed(backend, log, (message) => withBackendClone({ backend, backendDir, env, timeoutMs, log: message }, () => {
    if (!existsSync(join(backendDir, REGISTRY_FILE))) {
      throw new SeedUploadError(`The Backend has no ${REGISTRY_FILE}, so it has not been filled from the publish branch yet (or BACKEND_REPO names another repository). Nothing was uploaded.`);
    }
    mergeStateFiles({ backendDir, stateDir, direction: 'upload', target: backendDir });
    const records = readFacts(join(backendDir, FACTS_DIR)).size;
    const { pushed } = pushState({ dir: backendDir, message: `Upload seed IPA facts (${records} IPAs)`, log: message, env, timeoutMs });
    return { records, pushed };
  }));
}

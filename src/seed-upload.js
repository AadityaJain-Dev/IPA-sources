// `seed-upload`: puts the local seed run's facts store into `_state/` on the publish branch and pushes it
// (spec "Local seed run"). Uses a temporary git worktree so the user's checkout is never touched.
// `seedDownload` does the reverse, so a seed can continue on another computer.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { FactsMap, addFactsText, readFacts, writeFactsFolder, migrateFacts, legacyFileOf, FACTS_DIR, LEGACY_FACTS_FILE, SHARD_FILES } from './facts-store.js';
import { neverAttempted, mergeFacts, STATE_DIR } from './pipeline.js';
import { includedEntries } from './aggregate.js';

export class SeedUploadError extends Error {}

function gitRunner(cwd, env, timeoutMs) {
  return (args, { dir = cwd, allowFail = false } = {}) => {
    try {
      return execFileSync('git', args, { cwd: dir, timeout: timeoutMs, env: { ...process.env, ...env }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 512 * 1024 * 1024 }).trim();
    } catch (error) {
      if (allowFail) return null;
      throw new SeedUploadError(`git ${args.join(' ')} failed: ${(error.stderr || error.message).trim()}`);
    }
  };
}

/**
 * Options: repoDir (the git checkout), stateDir (where `seed` wrote its state), aggregateFile (the repo.json
 * the seed saved), force, remote, branch, log, env (extra git environment, for tests).
 * Returns { records, pushed }.
 */
export function seedUpload({ repoDir, stateDir, aggregateFile, excludedOrigins = [], force = false, remote = 'origin', branch = 'publish', log = () => {}, env = {} }) {
  const local = join(stateDir, FACTS_DIR);
  const oldLocal = legacyFileOf(local);
  if (existsSync(oldLocal)) {
    if (!existsSync(local)) throw new SeedUploadError(`${oldLocal} is the facts store in its old single-file form. Run "npm run seed" once first; it moves it into ${local}.`);
    migrateFacts(local, { log }); // only reports the old file as left over
  }
  const seedFacts = readFacts(local);
  if (seedFacts.size === 0) throw new SeedUploadError(`Nothing to upload: ${local} is empty or missing. Run "npm run seed" first.`);
  if (!existsSync(aggregateFile)) throw new SeedUploadError(`${aggregateFile} is missing. Run "npm run seed" first.`);
  const entries = includedEntries(JSON.parse(readFileSync(aggregateFile, 'utf8')).apps ?? [], excludedOrigins);
  const missing = neverAttempted(entries, seedFacts).length;
  if (missing > 0 && !force) {
    throw new SeedUploadError(`${missing} IPAs were never attempted. Run "npm run seed" again to finish, or pass --force to upload anyway.`);
  }

  const git = gitRunner(repoDir, env);
  const worktree = resolve(stateDir, '..', 'publish-upload');
  if (existsSync(worktree)) {
    git(['worktree', 'remove', '--force', worktree], { allowFail: true });
    rmSync(worktree, { recursive: true, force: true });
  }
  git(['worktree', 'prune']);

  const exists = git(['ls-remote', '--exit-code', '--heads', remote, branch], { allowFail: true }) !== null;
  try {
    if (exists) {
      git(['fetch', remote, `+refs/heads/${branch}:refs/remotes/${remote}/${branch}`]);
      git(['worktree', 'add', '--detach', worktree, `${remote}/${branch}`]);
    } else {
      log(`The ${branch} branch does not exist yet; creating it.`);
      git(['worktree', 'add', '--detach', worktree, 'HEAD']);
      git(['checkout', '--orphan', `${branch}-seed-upload`], { dir: worktree });
      git(['rm', '-r', '-f', '-q', '.'], { dir: worktree, allowFail: true });
    }

    const target = join(worktree, STATE_DIR, FACTS_DIR);
    mkdirSync(join(worktree, STATE_DIR), { recursive: true });
    migrateFacts(target, { log }); // the branch may still hold the old single file
    const merged = mergeFacts(readFacts(target), seedFacts);
    writeFactsFolder(target, merged);
    git(['add', '-A', '-f', '--', `${STATE_DIR}/${FACTS_DIR}`], { dir: worktree });
    if (!existsSync(legacyFileOf(target))) git(['rm', '--cached', '-q', '--ignore-unmatch', '--', `${STATE_DIR}/${LEGACY_FACTS_FILE}`], { dir: worktree });
    if (git(['diff', '--cached', '--quiet'], { dir: worktree, allowFail: true }) !== null) {
      log(`${branch} already has these facts; nothing to push.`);
      return { records: merged.size, pushed: false };
    }
    git(['commit', '-q', '-m', `Upload seed IPA facts (${merged.size} IPAs)`], { dir: worktree });
    git(['push', remote, `HEAD:refs/heads/${branch}`], { dir: worktree });
    log(`Pushed ${merged.size} IPA records to ${remote}/${branch}.`);
    return { records: merged.size, pushed: true };
  } finally {
    git(['worktree', 'remove', '--force', worktree], { allowFail: true });
    rmSync(worktree, { recursive: true, force: true });
    if (!exists) git(['branch', '-D', `${branch}-seed-upload`], { allowFail: true });
  }
}

/**
 * The facts store on `ref`: its folder, or the old single file while there is no folder. Null when there is neither.
 */
function factsOn(git, ref, warn) {
  const listing = git(['ls-tree', '-r', '--name-only', ref, '--', `${STATE_DIR}/`], { allowFail: true });
  const names = new Set((listing ?? '').split('\n'));
  const old = `${STATE_DIR}/${LEGACY_FACTS_FILE}`;
  let files = SHARD_FILES.map((name) => `${STATE_DIR}/${FACTS_DIR}/${name}`).filter((path) => names.has(path));
  if (files.length === 0) files = names.has(old) ? [old] : [];
  else if (names.has(old)) warn(`Left over: ${ref}:${old} is not read, because the facts store is ${STATE_DIR}/${FACTS_DIR}/.`);
  if (files.length === 0) return null;
  const facts = new FactsMap();
  for (const path of files) addFactsText(facts, git(['show', `${ref}:${path}`]));
  return facts;
}

/**
 * Merges the facts store on the publish branch into the local one (an `ok` record wins, otherwise the
 * newer attempt), so a seed started on one computer continues on another. Never pushes anything.
 * Returns { downloaded, records }: downloaded is 0 when the branch or its facts store does not exist.
 */
export function seedDownload({ repoDir, stateDir, remote = 'origin', branch = 'publish', log = () => {}, warn = log, env = {}, timeoutMs, git = gitRunner(repoDir, env, timeoutMs) }) {
  const dir = join(stateDir, FACTS_DIR);
  const local = readFacts(dir);
  if (git(['ls-remote', '--exit-code', '--heads', remote, branch], { allowFail: true }) === null) {
    return { downloaded: 0, records: local.size };
  }
  git(['fetch', '-q', remote, `+refs/heads/${branch}:refs/remotes/${remote}/${branch}`]);
  const published = factsOn(git, `${remote}/${branch}`, warn);
  if (!published?.size) return { downloaded: 0, records: local.size };
  mkdirSync(stateDir, { recursive: true });
  migrateFacts(dir, { log: warn });
  const merged = mergeFacts(local, published);
  writeFactsFolder(dir, merged);
  log(`Merged ${published.size} IPA records from ${remote}/${branch} into ${dir} (now ${merged.size}).`);
  return { downloaded: published.size, records: merged.size };
}

/** How long each git call of the seed's merge may take before the seed carries on without it. */
export const MERGE_TIMEOUT_MS = 30_000;

/**
 * The first step of every `seed`: merges the publish branch's facts into the local store, so no IPA that `publish`
 * already has a record for is read again. Never stops the seed: if the branch cannot be reached (or git takes longer
 * than 30 s) it says so and the seed continues from the local store. `noDownload` skips the step and makes no git call.
 * Returns { merged, records }.
 */
export function mergePublishFacts({ repoDir, stateDir, noDownload = false, remote = 'origin', branch = 'publish', log = () => {}, env = {}, download = seedDownload, git, timeoutMs = MERGE_TIMEOUT_MS }) {
  if (noDownload) return { merged: false, records: null };
  const ref = `${remote}/${branch}`;
  const couldNot = (reason, records) => {
    const local = readFacts(join(stateDir, FACTS_DIR)).size;
    log(`Could not merge IPA records from ${ref} (${reason}); ${local === 0 ? 'the local store is empty, starting from scratch' : 'continuing from the local store'}.`);
    return { merged: false, records };
  };
  try {
    const { downloaded, records } = download({ repoDir, stateDir, remote, branch, env, git, timeoutMs, log: () => {}, warn: log });
    if (!downloaded) return couldNot('the branch or its facts store was not found or not reachable', records);
    log(`Merged ${downloaded} IPA records from ${ref} (now ${records}).`);
    return { merged: true, records };
  } catch (error) {
    return couldNot(error.message, null);
  }
}

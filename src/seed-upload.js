// `seed-upload`: puts the local seed run's facts store into `_state/` on the publish branch and pushes it
// (spec "Local seed run"). Uses a temporary git worktree so the user's checkout is never touched.
// `seedDownload` does the reverse, so a seed can continue on another computer.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { readFactsFile, compactFactsFile } from './facts-store.js';
import { neverAttempted, mergeFacts, STATE_DIR, FACTS_FILE } from './pipeline.js';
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
  const seedFacts = readFactsFile(join(stateDir, FACTS_FILE));
  if (seedFacts.size === 0) throw new SeedUploadError(`Nothing to upload: ${join(stateDir, FACTS_FILE)} is empty or missing. Run "npm run seed" first.`);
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

    const target = join(worktree, STATE_DIR, FACTS_FILE);
    mkdirSync(join(worktree, STATE_DIR), { recursive: true });
    const merged = mergeFacts(readFactsFile(target), seedFacts);
    compactFactsFile(target, merged);
    git(['add', join(STATE_DIR, FACTS_FILE)], { dir: worktree });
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
 * Merges the facts store on the publish branch into the local one (an `ok` record wins, otherwise the
 * newer attempt), so a seed started on one computer continues on another. Never pushes anything.
 * Returns { downloaded, records }: downloaded is 0 when the branch or its facts store does not exist.
 */
export function seedDownload({ repoDir, stateDir, remote = 'origin', branch = 'publish', log = () => {}, env = {}, timeoutMs, git = gitRunner(repoDir, env, timeoutMs) }) {
  const path = join(stateDir, FACTS_FILE);
  const local = readFactsFile(path);
  if (git(['ls-remote', '--exit-code', '--heads', remote, branch], { allowFail: true }) === null) {
    return { downloaded: 0, records: local.size };
  }
  git(['fetch', '-q', remote, `+refs/heads/${branch}:refs/remotes/${remote}/${branch}`]);
  const text = git(['show', `${remote}/${branch}:${STATE_DIR}/${FACTS_FILE}`], { allowFail: true });
  if (!text) return { downloaded: 0, records: local.size };
  const tempDir = mkdtempSync(join(tmpdir(), 'seed-download-'));
  try {
    const tempFile = join(tempDir, FACTS_FILE);
    writeFileSync(tempFile, `${text}\n`);
    const published = readFactsFile(tempFile);
    mkdirSync(stateDir, { recursive: true });
    const merged = mergeFacts(local, published);
    compactFactsFile(path, merged);
    log(`Merged ${published.size} IPA records from ${remote}/${branch} into ${path} (now ${merged.size}).`);
    return { downloaded: published.size, records: merged.size };
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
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
    const local = readFactsFile(join(stateDir, FACTS_FILE)).size;
    log(`Could not merge IPA records from ${ref} (${reason}); ${local === 0 ? 'the local store is empty, starting from scratch' : 'continuing from the local store'}.`);
    return { merged: false, records };
  };
  try {
    const { downloaded, records } = download({ repoDir, stateDir, remote, branch, env, git, timeoutMs, log: () => {} });
    if (!downloaded) return couldNot('the branch or its facts store was not found or not reachable', records);
    log(`Merged ${downloaded} IPA records from ${ref} (now ${records}).`);
    return { merged: true, records };
  } catch (error) {
    return couldNot(error.message, null);
  }
}

// Keeps a state folder that is a git clone in step with its remote (spec "Outputs", "State folder sync").
// Both the remote and its credentials come from the caller. Only the files in STATE_FILES are ever committed.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { STATE_FILES, MERGE_RULES } from './state-files.js';

export class BackendError extends Error {}

const TIMEOUT_MS = 30_000;
const RETRIES = 3;

/** Hides the credentials in any URL, and bare GitHub tokens. */
export function redact(text) {
  return String(text)
    .replace(/\b([a-z][a-z0-9+.-]*:\/\/)[^/\s'"]*@/gi, '$1***@')
    .replace(/\b(gh[pousr]_|github_pat_)[A-Za-z0-9_]+/g, '***');
}

/** Runs git in `dir`, returning stdout (a Buffer with `binary`), or null for a failure with `allowFail`. */
function gitRunner(dir, env, timeoutMs) {
  return (args, { allowFail = false, binary = false } = {}) => {
    try {
      // autocrlf off: state files must arrive and leave byte for byte, on Windows too.
      const output = execFileSync('git', ['-c', 'core.autocrlf=false', ...args], {
        cwd: dir, timeout: timeoutMs, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', ...env },
        stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 512 * 1024 * 1024,
      });
      return binary ? output : output.toString('utf8').replace(/\n$/, '');
    } catch (error) {
      if (allowFail) return null;
      const reason = error.code === 'ETIMEDOUT' ? `no answer in ${timeoutMs / 1000} s` : error.stderr?.toString().trim() || error.message;
      throw new BackendError(redact(`git ${args.join(' ')} failed: ${reason}`));
    }
  };
}

// Without this check, git run in a plain folder would act on whatever repository surrounds it.
const isClone = (dir) => existsSync(join(dir, '.git'));

const withoutCredentials = (url) => String(url).replace(/^([a-z][a-z0-9+.-]*:\/\/)[^/@]*@/i, '$1');

/**
 * Clones `remoteURL` into `dir`, or fetches it there, and makes the state files in `dir` the remote's: local changes
 * to tracked files and to state files are discarded, other untracked files are left alone. `dir` must be absent,
 * empty or a clone of `remoteURL`.
 */
export function pullState({ remoteURL, dir, branch = 'main', env = {}, timeoutMs = TIMEOUT_MS }) {
  const target = resolve(dir);
  const git = gitRunner(target, env, timeoutMs);
  if (!isClone(target)) {
    mkdirSync(target, { recursive: true });
    const wasEmpty = readdirSync(target).length === 0;
    try {
      git(['clone', '-q', '--', remoteURL, '.']);
    } catch (error) {
      // A clone cut off by the timeout can leave half a repository, which the next run would take for a clone.
      if (wasEmpty) rmSync(target, { recursive: true, force: true });
      throw error;
    }
    git(['remote', 'set-url', 'origin', remoteURL]);
  } else if (withoutCredentials(git(['config', '--get', 'remote.origin.url'], { allowFail: true })) !== withoutCredentials(remoteURL)) {
    throw new BackendError(`${target} is a clone of another repository; delete it or choose another folder.`);
  } else {
    git(['remote', 'set-url', 'origin', remoteURL]); // a new token, perhaps
    git(['fetch', '-q', 'origin']);
  }
  const ref = `refs/remotes/origin/${branch}`;
  if (git(['rev-parse', '-q', '--verify', ref], { allowFail: true }) === null) {
    if (git(['for-each-ref', 'refs/remotes/origin']) !== '') throw new BackendError(`The remote has no ${branch} branch.`);
    git(['symbolic-ref', 'HEAD', `refs/heads/${branch}`]); // an empty remote: the first push creates the branch
    return;
  }
  git(['checkout', '-q', '-f', '-B', branch, ref]);
  git(['clean', '-q', '-f', '-d', '-x', '--', ...STATE_FILES.map((file) => file.path)]);
}

/** path → blob ID of the files one state file (or folder) has in `commit`. */
function blobs(git, commit, path) {
  if (!commit) return new Map();
  const listing = git(['ls-tree', '-r', '-z', '--full-tree', commit, '--', path]);
  return new Map(listing.split('\0').filter(Boolean).map((line) => {
    const [meta, name] = line.split('\t');
    return [name, meta.split(' ')[2]];
  }));
}

/**
 * Works out, without touching `dir`, what every state file should hold on top of `theirs`. Returns the changes to
 * make to our copy: { path, data }, where `data` null means the file goes.
 */
function mergeChanges(git, stateFiles, { base, ours, theirs }) {
  const changes = [];
  const scratch = mkdtempSync(join(tmpdir(), 'state-merge-'));
  const blob = (id) => git(['cat-file', 'blob', id], { binary: true });
  try {
    // The two copies of the index a folder's rule reads (rule `follows`).
    const indexesOf = (index) => Object.fromEntries(Object.entries({ ours, theirs }).map(([side, commit]) => {
      const [id] = blobs(git, commit, index).values();
      const copy = join(scratch, `${side}-index`);
      rmSync(copy, { force: true });
      if (id) writeFileSync(copy, blob(id));
      return [side, copy];
    }));
    for (const { path, rule, index } of stateFiles) {
      const [b, o, t] = [base, ours, theirs].map((commit) => blobs(git, commit, path));
      for (const file of new Set([...b.keys(), ...o.keys(), ...t.keys()])) {
        const [was, mine, remote] = [b, o, t].map((side) => side.get(file));
        if (mine === remote) continue;
        if (rule !== 'theirs' && remote === was) continue; // only we changed it
        // A side we did not change takes the remote's copy, except the registry, whose pins are always checked.
        if (mine === was && rule !== 'registry') {
          changes.push({ path: file, data: remote ? blob(remote) : null });
          continue;
        }
        const paths = {};
        for (const [side, id] of Object.entries({ base: was, ours: mine, theirs: remote })) {
          paths[side] = join(scratch, side);
          rmSync(paths[side], { force: true });
          if (id) writeFileSync(paths[side], blob(id));
        }
        const out = join(scratch, 'out');
        rmSync(out, { force: true });
        MERGE_RULES[rule]({ ...paths, out, ...(index && { name: file.slice(path.length), indexes: indexesOf(index) }) });
        changes.push({ path: file, data: existsSync(out) ? readFileSync(out) : null });
      }
    }
    return changes;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

/** Commits what changed in the state files. Files outside the list, and any already staged, are left alone. */
function commitState(git, stateFiles, dir, message) {
  const changed = [];
  for (const { path, rule } of stateFiles) {
    if (rule === 'theirs') continue; // the writer never writes these
    if (rule === 'retired' && existsSync(join(dir, path))) continue; // only its removal is committed
    if (!existsSync(join(dir, path)) && git(['ls-files', '--', path]) === '') continue;
    git(['add', '-A', '-f', '--', path]);
    if (git(['diff', '--cached', '--name-only', '--', path]) !== '') changed.push(path);
  }
  if (changed.length) git(['commit', '-q', '-m', message, '--', ...changed]);
}

/** Moves onto `theirs`, keeping the working folder, then writes the merged state files over ours. */
function rebuild(git, stateFiles, dir, { base, theirs }) {
  const changes = mergeChanges(git, stateFiles, { base, ours: 'HEAD', theirs }); // may throw, before anything is touched
  git(['reset', '-q', '--mixed', theirs]);
  for (const { path, data } of changes) {
    if (data === null) rmSync(join(dir, path), { force: true });
    else {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), data);
    }
  }
}

/**
 * Commits the changed state files in the clone `dir` and pushes them. A rejected push is rebuilt on the remote's
 * new tip, each file merged by its rule, and tried again up to 3 times. Throws PinConflictError, without pushing,
 * when the merge would change a Variant registry pin this writer used. Returns { pushed }: false when there was
 * nothing to push. Tests give `stateFiles` in place of the state-file list.
 */
export function pushState({ dir, message, log = () => {}, env = {}, timeoutMs = TIMEOUT_MS, stateFiles = STATE_FILES }) {
  const target = resolve(dir);
  if (!isClone(target)) throw new BackendError(`${target} is not a git clone.`);
  const git = gitRunner(target, env, timeoutMs);
  const branch = git(['symbolic-ref', '--short', 'HEAD']);
  const ref = `refs/remotes/origin/${branch}`;
  const rev = (name) => git(['rev-parse', '-q', '--verify', name], { allowFail: true });

  // The last remote commit our own history holds: what this writer started from (null for an empty remote).
  let base = rev(ref) && git(['merge-base', 'HEAD', ref], { allowFail: true });
  commitState(git, stateFiles, target, message);

  for (let retry = 0; ; retry += 1) {
    const tip = rev(ref);
    if (retry > 0 && tip === rev('HEAD')) return { pushed: true }; // the push arrived although git reported a failure
    if (tip && tip !== base) {
      rebuild(git, stateFiles, target, { base, theirs: tip });
      base = tip;
      commitState(git, stateFiles, target, message);
    }
    const head = rev('HEAD');
    if (!head || head === tip) return { pushed: false };
    try {
      git(['push', '-q', 'origin', `HEAD:refs/heads/${branch}`]);
      log(`Pushed the state to ${branch}.`);
      return { pushed: true };
    } catch (error) {
      if (retry === RETRIES) throw new BackendError(`Could not push the state after ${RETRIES} retries. ${error.message}`);
      log(`The push failed; fetching and merging (retry ${retry + 1} of ${RETRIES}).`);
      git(['fetch', '-q', 'origin'], { allowFail: true }); // if this fails too, the retries run out
    }
  }
}

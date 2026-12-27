// Keeps a state folder that is a git clone in step with its remote (spec "Outputs", "State folder sync").
// Both the remote and its credentials come from the caller. Only the files in STATE_FILES are ever committed.
// The one module that runs git.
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

/**
 * Runs git in `dir`, returning stdout (a Buffer with `binary`), or null for a failure with `allowFail`. `asCloned`
 * leaves the line-ending setting as the clone has it, to tell what its owner changed.
 */
function gitRunner(dir, env, timeoutMs, { asCloned = false } = {}) {
  return (args, { allowFail = false, binary = false } = {}) => {
    try {
      // autocrlf off: state files must arrive and leave byte for byte, on Windows too.
      const output = execFileSync('git', [...(asCloned ? [] : ['-c', 'core.autocrlf=false']), ...args], {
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

// A remote naming a repository on GitHub: HTTPS, ssh:// or the scp-like form, with or without a user or token.
const GITHUB_REMOTE = /^(?:(?:https|ssh):\/\/(?:[^/@]*@)?github\.com\/|[^/@:]+@github\.com:)([^/]+\/[^/]+?)(?:\.git)?\/?$/i;

/** Whether the remote `url` is the GitHub repository `repo` (`owner/name`), whatever the case. */
export const namesGitHubRepo = (url, repo) => GITHUB_REMOTE.exec(String(url))?.[1].toLowerCase() === repo.toLowerCase();

const statePaths = () => STATE_FILES.map((file) => file.path);

function listed(names) {
  const more = names.length > 5 ? ` and ${names.length - 5} more` : '';
  return `${names.slice(0, 5).join(', ')}${more}`;
}

/**
 * For a clone of the user's own (BACKEND_DIR): stops, before any network call, unless `dir` is a clone whose origin is
 * `remoteURL` or the GitHub repository `repo`, holding nothing a pull would lose. Its messages name neither the
 * repository nor the folder, which may be named after it.
 */
export function checkOwnClone({ dir, remoteURL, repo, branch = 'main', env = {}, timeoutMs = TIMEOUT_MS }) {
  const target = resolve(dir);
  const refuse = (what) => {
    throw new BackendError(`BACKEND_DIR ${what} Nothing was done.`);
  };
  if (!existsSync(target)) refuse('names a folder that does not exist. It must be an existing clone of the Backend.');
  if (!isClone(target)) refuse('is not a git clone. It must be an existing clone of the Backend.');
  // As cloned: line endings the user's own git wrote are not changes.
  const git = gitRunner(target, env, timeoutMs, { asCloned: true });
  git(['rev-parse', '--git-dir']); // shows git's own reason when it will not use the folder at all

  const remotes = (key) => (git(['config', '--get-all', `remote.origin.${key}`], { allowFail: true }) ?? '').split('\n').filter(Boolean);
  const urls = remotes('url');
  const isBackend = (url) => withoutCredentials(url) === withoutCredentials(remoteURL) || namesGitHubRepo(url, repo);
  // Every URL: without a pushurl, a push goes to all of them.
  if (!urls.length || ![...urls, ...remotes('pushurl')].every(isBackend)) {
    refuse('is not a clone of the repository BACKEND_REPO names: its origin must be https://github.com/owner/name, git@github.com:owner/name or ssh://git@github.com/owner/name.');
  }

  const names = (args) => git(args).split('\0').filter(Boolean);
  const uncommitted = [
    ...names(['status', '--porcelain', '-z', '--no-renames', '--untracked-files=no']).map((line) => line.slice(3)),
    ...names(['ls-files', '-z', '--others', '--', ...statePaths()]), // ignored ones too: the pull removes them
  ];
  if (uncommitted.length) refuse(`has uncommitted changes, which the seed would discard (${listed(uncommitted)}). Commit and push them, or discard them.`);

  const exists = (name) => git(['rev-parse', '-q', '--verify', name], { allowFail: true }) !== null;
  const detached = git(['symbolic-ref', '-q', 'HEAD'], { allowFail: true }) === null;
  const local = [`refs/heads/${branch}`, ...(detached ? ['HEAD'] : [])].filter(exists);
  if (local.length && git(['rev-list', '-n', '1', ...local, '--not', '--remotes=origin'])) {
    refuse(`has commits that were never pushed, which the seed would drop. Push them, or drop them with "git reset --hard origin/${branch}".`);
  }
}

/**
 * Drops what the seed itself left in a clone of the user's own since `pullState`: uncommitted files, and a commit that
 * did not reach the remote (its data is still in the local state folder).
 */
export function restoreClone({ dir, branch = 'main', env = {}, timeoutMs = TIMEOUT_MS }) {
  const git = gitRunner(resolve(dir), env, timeoutMs);
  const ref = `refs/remotes/origin/${branch}`;
  if (git(['rev-parse', '-q', '--verify', ref], { allowFail: true }) === null) return;
  git(['reset', '-q', '--hard', ref], { allowFail: true });
  git(['clean', '-q', '-f', '-d', '-x', '--', ...statePaths()], { allowFail: true });
}

/**
 * git's environment for committing under the identity git resolves in `dir` (its local config, else the global one),
 * without writing any config. A variable already set wins, as it does in git; with no identity, git decides.
 */
export function commitIdentity({ dir, env = {}, timeoutMs = TIMEOUT_MS }) {
  const git = gitRunner(resolve(dir), env, timeoutMs);
  const current = { ...process.env, ...env };
  const identity = {};
  for (const key of ['name', 'email']) {
    const value = git(['config', '--get', `user.${key}`], { allowFail: true });
    for (const role of ['AUTHOR', 'COMMITTER']) {
      const variable = `GIT_${role}_${key.toUpperCase()}`;
      if (value && !current[variable]) identity[variable] = value;
    }
  }
  return identity;
}

/**
 * Clones `remoteURL` into `dir`, or fetches it there, and makes the state files in `dir` the remote's: local changes
 * to tracked files and to state files are discarded, other untracked files are left alone. `dir` must be absent,
 * empty or a clone of `remoteURL`.
 *
 * With `ownCloneOf` (the Backend's `owner/name`), `dir` is a clone of the user's own: it is never cloned, its remote is
 * used as it is, and instead of discarding anything of the user's the pull stops (`checkOwnClone`).
 */
export function pullState({ remoteURL, dir, branch = 'main', env = {}, timeoutMs = TIMEOUT_MS, ownCloneOf }) {
  const target = resolve(dir);
  const git = gitRunner(target, env, timeoutMs);
  const own = ownCloneOf !== undefined;
  if (own) {
    checkOwnClone({ dir: target, remoteURL, repo: ownCloneOf, branch, env, timeoutMs });
    git(['fetch', '-q', 'origin']);
  } else if (!isClone(target)) {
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
  git(['clean', '-q', '-f', '-d', '-x', '--', ...statePaths()]);
  // checkout skips files git holds unchanged, so CRLF line endings the user's git wrote would stay. With nothing
  // uncommitted, an emptied index makes the reset write every file anew.
  if (own) {
    git(['read-tree', '--empty']);
    git(['reset', '-q', '--hard']);
  }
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

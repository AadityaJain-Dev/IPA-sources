import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { pullState, pushState, redact } from '../../src/backend.js';
import { PinConflictError } from '../../src/state-files.js';
import { openFactsStore } from '../../src/facts-store.js';
import { main } from '../../src/cli.js';

const env = { GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.invalid', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.invalid' };
const git = (args, cwd) => execFileSync('git', ['-c', 'core.autocrlf=false', ...args], { cwd, env: { ...process.env, ...env }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

const lines = (...records) => records.map((r) => `${JSON.stringify(r)}\n`).join('');
const ok = (url) => ({ url, status: 'ok', checkedAt: '2026-12-20' });
const registry = (variants) => `${JSON.stringify({ version: 1, libraries: [], sources: { demo: { 'com.a': { keeper: 'x|ext', variants } } } }, null, 2)}\n`;
const variant = (id) => ({ id, entries: [] });
const PINNED = { 'x|ext': variant('com.a') };

// One file of the facts store, and URLs whose records all belong in it.
const factsFileOf = (url) => `ipa-facts/${createHash('sha1').update(url).digest('hex')[0]}.jsonl`;
const FIRST = 'https://a/1.ipa';
const FACTS = factsFileOf(FIRST);
function neighbour(name) {
  for (let n = 0; ; n += 1) {
    const url = `https://a/${name}-${n}.ipa`;
    if (factsFileOf(url) === FACTS) return url;
  }
}
const [SECOND, OURS, THEIRS] = ['2', 'ours', 'theirs'].map(neighbour);

const START = {
  [FACTS]: lines(ok(FIRST)),
  'variants.json': registry(PINNED),
  'hosts.json': '{"version":1}\n',
  'avatars/github-a.png': 'picture-a',
  'bridges.json': '{"slug":"https://private.example/feed.json"}\n',
};

function write(dir, files) {
  for (const [path, content] of Object.entries(files)) {
    if (content === null) {
      rmSync(join(dir, path));
      continue;
    }
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
}

let template; // the bare repository holding START, built once and copied, as git is slow to start on Windows

function createRemote(root, files) {
  const remote = join(root, 'remote.git');
  git(['init', '-q', '--bare', '-b', 'main', remote], root);
  if (files) {
    const setup = join(root, 'setup');
    git(['clone', '-q', remote, setup], root);
    git(['checkout', '-q', '-B', 'main'], setup);
    write(setup, files);
    git(['add', '-A'], setup);
    git(['commit', '-q', '-m', 'start'], setup);
    git(['push', '-q', 'origin', 'main'], setup);
  }
  return remote;
}

/** A local bare remote holding START on main, or nothing at all with `empty`. */
function remoteWith({ empty = false } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'backend-'));
  const remote = join(root, 'remote.git');
  if (empty) createRemote(root, null);
  else {
    template ??= createRemote(mkdtempSync(join(tmpdir(), 'backend-template-')), START);
    cpSync(template, remote, { recursive: true });
  }
  /** A writer's clone of the remote. */
  const clone = (name) => {
    const dir = join(root, name);
    pullState({ remoteURL: remote, dir, env });
    return dir;
  };
  const show = (path) => git(['show', `main:${path}`], remote);
  const tracked = () => git(['ls-tree', '-r', '--name-only', 'main'], remote).split('\n');
  const commits = () => Number(git(['rev-list', '--count', 'main'], remote));
  return { root, remote, clone, show, tracked, commits };
}

/** Changes files on the remote from another clone, like a second writer. */
function otherWriter(backend, files) {
  const dir = backend.clone(`other-${backend.commits()}`);
  write(dir, files);
  git(['add', '-A'], dir);
  git(['commit', '-q', '-m', 'other writer'], dir);
  git(['push', '-q', 'origin', 'main'], dir);
}

const push = (dir, options = {}) => pushState({ dir, message: 'run', env, ...options });

test('the first pull clones the remote, byte for byte', () => {
  const backend = remoteWith();
  const dir = backend.clone('a');
  for (const [path, content] of Object.entries(START)) assert.equal(readFileSync(join(dir, path), 'utf8'), content, path);
});

test('a later pull makes the state files match the remote and leaves other files alone', () => {
  const backend = remoteWith();
  const dir = backend.clone('a');
  write(dir, { 'hosts.json': 'local edit', 'avatars/untracked.png': 'x', 'notes.txt': 'mine' });
  otherWriter(backend, { [FACTS]: lines(ok(SECOND)) });
  pullState({ remoteURL: backend.remote, dir, env });
  assert.equal(readFileSync(join(dir, FACTS), 'utf8'), lines(ok(SECOND)));
  assert.equal(readFileSync(join(dir, 'hosts.json'), 'utf8'), START['hosts.json']);
  assert.equal(existsSync(join(dir, 'avatars/untracked.png')), false);
  assert.equal(readFileSync(join(dir, 'notes.txt'), 'utf8'), 'mine');
});

test('a pull refuses a folder that is a clone of something else', () => {
  const backend = remoteWith();
  const dir = backend.clone('a');
  assert.throws(() => pullState({ remoteURL: remoteWith().remote, dir, env }), /clone of another repository/);
});

test('an empty remote can be pulled and then filled on main', () => {
  const backend = remoteWith({ empty: true });
  const dir = backend.clone('a');
  write(dir, { 'variants.json': registry(PINNED) });
  assert.deepEqual(push(dir), { pushed: true });
  assert.deepEqual(backend.tracked(), ['variants.json']);
});

test('nothing to commit pushes nothing', () => {
  const backend = remoteWith();
  const dir = backend.clone('a');
  write(dir, { 'notes.txt': 'not a state file' });
  assert.deepEqual(push(dir), { pushed: false });
  assert.equal(backend.commits(), 1);
});

test('a clean push commits the state files and nothing outside the list', () => {
  const backend = remoteWith();
  const dir = backend.clone('a');
  write(dir, {
    [FACTS]: lines(ok(FIRST), ok(SECOND)),
    'avatars/github-b.png': 'picture-b',
    'avatars/github-a.png': null,
    'notes.txt': 'untracked',
    'ipa-facts.0.jsonl.tmp': 'half written',
    'staged.txt': 'staged by someone',
  });
  git(['add', 'staged.txt'], dir);
  assert.deepEqual(push(dir), { pushed: true });
  assert.deepEqual(backend.tracked(), ['avatars/github-b.png', 'bridges.json', 'hosts.json', FACTS, 'variants.json']);
  assert.equal(git(['log', '-1', '--format=%s', 'main'], backend.remote), 'run');
  assert.equal(readFileSync(join(dir, 'notes.txt'), 'utf8'), 'untracked');
});

test('a rejected push is merged and retried, keeping both writers\' Variants and every pin', () => {
  const backend = remoteWith();
  const dir = backend.clone('a');
  otherWriter(backend, {
    [FACTS]: lines(ok(FIRST), ok(THEIRS)),
    'variants.json': registry({ ...PINNED, 'z|ext': variant('com.a.z') }),
    'README.md': 'added by hand',
  });
  write(dir, {
    [FACTS]: lines(ok(FIRST), ok(OURS)),
    'variants.json': registry({ ...PINNED, 'y|ext': variant('com.a.y') }),
  });
  const messages = [];
  assert.deepEqual(push(dir, { log: (m) => messages.push(m) }), { pushed: true });
  assert.equal(backend.commits(), 3);
  assert.match(backend.show(FACTS), /1\.ipa[\s\S]*ours-[\s\S]*theirs-/);
  const { variants } = JSON.parse(backend.show('variants.json')).sources.demo['com.a'];
  assert.deepEqual([variants['x|ext'].id, variants['y|ext'].id, variants['z|ext'].id], ['com.a', 'com.a.y', 'com.a.z']);
  assert.equal(backend.show('README.md'), 'added by hand');
  assert.match(messages.join('\n'), /retry 1 of 3/);
});

test('a rejected push from a shallow clone, as the workflow checks out, is merged too', () => {
  const backend = remoteWith();
  otherWriter(backend, { 'hosts.json': '{"version":2}\n' });
  const dir = join(backend.root, 'shallow');
  git(['clone', '-q', '--depth', '1', pathToFileURL(backend.remote).href, dir], backend.root);
  otherWriter(backend, { [FACTS]: lines(ok(THEIRS)) });
  write(dir, { 'variants.json': registry({ ...PINNED, 'y|ext': variant('com.a.y') }) });
  assert.deepEqual(push(dir), { pushed: true });
  assert.match(backend.show(FACTS), /theirs-/);
  assert.match(backend.show('variants.json'), /com\.a\.y/);
  assert.match(backend.show('hosts.json'), /"version":2/);
});

test('a pin conflict fails without pushing', () => {
  const backend = remoteWith();
  const dir = backend.clone('a');
  otherWriter(backend, { 'variants.json': registry({ ...PINNED, 'y|ext': variant('com.a.remote') }) });
  write(dir, { 'variants.json': registry({ ...PINNED, 'y|ext': variant('com.a.mine') }) });
  assert.throws(() => push(dir), PinConflictError);
  assert.equal(backend.commits(), 2);
  assert.match(backend.show('variants.json'), /com\.a\.remote/);
  assert.throws(() => push(dir), PinConflictError, 'trying again does not slip it through');
  assert.equal(backend.commits(), 2);
});

test('after a rejected push ours files keep this writer\'s copy and theirs files the remote\'s', () => {
  const backend = remoteWith();
  const dir = backend.clone('a');
  otherWriter(backend, {
    'hosts.json': 'remote hosts',
    'avatars/github-a.png': 'remote a',
    'avatars/github-remote.png': 'remote only',
    'bridges.json': 'remote bridges',
  });
  write(dir, { 'hosts.json': 'our hosts', 'avatars/github-a.png': 'our a', 'avatars/github-ours.png': 'ours only', 'bridges.json': 'edited locally' });
  push(dir);
  assert.equal(backend.show('hosts.json'), 'our hosts');
  assert.equal(backend.show('avatars/github-a.png'), 'our a');
  assert.equal(backend.show('avatars/github-remote.png'), 'remote only');
  assert.equal(backend.show('avatars/github-ours.png'), 'ours only');
  assert.equal(backend.show('bridges.json'), 'remote bridges');
  assert.equal(readFileSync(join(dir, 'bridges.json'), 'utf8'), 'remote bridges');
});

test('a file this writer did not change keeps the remote\'s newer copy', () => {
  const backend = remoteWith();
  const dir = backend.clone('a');
  otherWriter(backend, { 'hosts.json': 'newer hosts', 'avatars/github-a.png': null });
  write(dir, { [FACTS]: lines(ok(OURS)) });
  push(dir);
  assert.equal(backend.show('hosts.json'), 'newer hosts');
  assert.ok(!backend.tracked().includes('avatars/github-a.png'));
});

test('bridges.json is never committed, on a clean push either', () => {
  const backend = remoteWith();
  const dir = backend.clone('a');
  write(dir, { 'bridges.json': 'edited locally' });
  assert.deepEqual(push(dir), { pushed: false });
  assert.equal(backend.show('bridges.json'), START['bridges.json'].trim());
});

test('a push that is always rejected is retried 3 times and then fails', () => {
  const backend = remoteWith();
  const dir = backend.clone('a');
  const tries = join(backend.root, 'tries').replaceAll('\\', '/');
  const hook = join(backend.remote, 'hooks', 'pre-receive');
  writeFileSync(hook, `#!/bin/sh\necho x >> "${tries}"\nexit 1\n`);
  chmodSync(hook, 0o755);
  write(dir, { 'hosts.json': 'changed' });
  assert.throws(() => push(dir), /Could not push the state after 3 retries/);
  assert.equal(readFileSync(tries, 'utf8').trim().split('\n').length, 4);
});

test('a folder that is not itself a git clone is refused, so no parent repository is touched', () => {
  const backend = remoteWith();
  const inside = join(backend.clone('a'), 'sub');
  write(inside, { 'hosts.json': 'x' });
  assert.throws(() => push(inside), /is not a git clone/);
  assert.equal(backend.commits(), 1);
});

test('a token in a URL never appears in an error', () => {
  const root = mkdtempSync(join(tmpdir(), 'backend-'));
  const url = 'https://x-access-token:sekrettoken@nowhere.invalid/o/r.git';
  assert.throws(
    () => pullState({ remoteURL: url, dir: join(root, 'a'), env }),
    (error) => !error.message.includes('sekrettoken') && error.message.includes('https://***@nowhere.invalid/o/r.git'),
  );
  const dir = remoteWith().clone('b');
  git(['remote', 'set-url', 'origin', url], dir);
  appendFileSync(join(dir, 'hosts.json'), 'more');
  const messages = [];
  assert.throws(() => push(dir, { log: (m) => messages.push(m) }), (error) => !error.message.includes('sekrettoken'));
  assert.doesNotMatch(messages.join('\n'), /sekrettoken/);
  assert.equal(redact("fatal: 'https://ghp_abc123@github.com/o/r' and ghs_def456"), "fatal: 'https://***@github.com/o/r' and ***");
});

test('state-push pushes a state folder and exits 0, or 1 when it cannot', async () => {
  Object.assign(process.env, env);
  const backend = remoteWith();
  const dir = backend.clone('a');
  const printed = [];
  const io = { out: (line) => printed.push(line), err: (line) => printed.push(line) };
  write(dir, { 'hosts.json': 'from the workflow' });
  assert.equal(await main(['state-push', '--state', dir, '--message', 'Daily run'], io), 0);
  assert.equal(backend.show('hosts.json'), 'from the workflow');
  assert.equal(git(['log', '-1', '--format=%s', 'main'], backend.remote), 'Daily run');
  assert.equal(await main(['state-push', '--state', dir], io), 0);
  assert.match(printed.join('\n'), /Nothing to push/);
  assert.equal(await main(['state-push', '--state', join(backend.root, 'missing')], io), 1);
  assert.equal(await main(['state-push'], io), 1);
});

/** Records in the writer's store, through the store itself. */
function record(dir, ...records) {
  const store = openFactsStore(join(dir, 'ipa-facts'));
  for (const r of records) store.append(r);
  store.compact();
}
const parsed = (text) => text.split('\n').filter(Boolean).map((line) => JSON.parse(line));

test('two writers who changed different records in one facts file are merged record by record, by pickRecord', () => {
  const backend = remoteWith();
  const a = backend.clone('a');
  const b = backend.clone('b');
  record(a, { url: OURS, status: 'ok', checkedAt: '2026-12-21' }, { url: SECOND, status: 'ok', checkedAt: '2026-12-21' });
  record(b, { url: THEIRS, status: 'ok', checkedAt: '2026-12-22' }, { url: SECOND, status: 'failed', lastTriedAt: '2026-12-25' });
  assert.deepEqual(push(b), { pushed: true });
  assert.deepEqual(push(a), { pushed: true });
  assert.deepEqual(parsed(backend.show(FACTS)).map((r) => [r.url, r.status]), [[FIRST, 'ok'], [SECOND, 'ok'], [OURS, 'ok'], [THEIRS, 'ok']]);
});

const OLD = 'ipa-facts.jsonl';
const oldStore = (...records) => ({ ...START, [FACTS]: null, [OLD]: lines(...records) });

/** A remote still holding the facts store as one file. */
function remoteWithOldStore() {
  const backend = remoteWith();
  otherWriter(backend, { [FACTS]: null, [OLD]: oldStore(ok(FIRST), ok(SECOND))[OLD] });
  return backend;
}

test('moving the old single file into the folder is pushed, the old file\'s removal included', () => {
  const backend = remoteWithOldStore();
  const dir = backend.clone('a');
  record(dir);
  assert.deepEqual(push(dir), { pushed: true });
  assert.ok(!backend.tracked().includes(OLD));
  assert.deepEqual(parsed(backend.show(FACTS)), [ok(FIRST), ok(SECOND)]);
  assert.equal(backend.tracked().filter((path) => path.startsWith('ipa-facts/')).length, 16);
  assert.equal(existsSync(join(backend.clone('b'), OLD)), false);
});

test('an old file another writer changed during the move is kept on the remote, not dropped', () => {
  const backend = remoteWithOldStore();
  const dir = backend.clone('a');
  otherWriter(backend, { [OLD]: lines(ok(FIRST), ok(SECOND), ok(THEIRS)) });
  record(dir, ok(OURS));
  assert.deepEqual(push(dir), { pushed: true });
  assert.equal(backend.show(OLD), lines(ok(FIRST), ok(SECOND), ok(THEIRS)).trim());
  assert.match(backend.show(FACTS), /ours-/);
});

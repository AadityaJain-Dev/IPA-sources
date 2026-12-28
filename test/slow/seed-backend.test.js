// `seed`, `seed-download` and `seed-upload` against a local bare repository standing in for the Backend.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { main } from '../../src/cli.js';
import { loadBackend, ConfigError } from '../../src/config.js';
import { mergeBackendState, BACKEND_TIMEOUT_MS } from '../../src/seed-upload.js';
import { FactsMap, readFacts, writeFactsFolder, FACTS_DIR } from '../../src/facts-store.js';
import { openArchive, ENTRY_ARCHIVE_DIR } from '../../src/entry-archive.js';
import { namesGitHubRepo } from '../../src/backend.js';

const identity = { GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.invalid', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.invalid' };
const git = (args, cwd) => execFileSync('git', ['-c', 'core.autocrlf=false', ...args], { cwd, env: { ...process.env, ...identity }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const temp = (prefix) => mkdtempSync(join(tmpdir(), prefix));
const lines = (...records) => records.map((r) => `${JSON.stringify(r)}\n`).join('');
const ok = (url, at, extra = {}) => ({ url, status: 'ok', checkedAt: at, ...extra });
const failed = (url, at, extra = {}) => ({ url, status: 'failed', lastTriedAt: at, ...extra });
const factsMap = (records) => new FactsMap(records.map((r) => [r.url, r]));

function write(dir, files) {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
}

/** What a filled Backend holds beside the facts store. */
const OTHER_FILES = {
  'variants.json': `${JSON.stringify({ version: 1, libraries: [], sources: {} })}\n`,
  'hosts.json': '{"version":1,"unreachable":{"actions.example":{}}}\n',
  'avatars/github-a.png': 'picture-a',
  'bridges.json': '{"slug":"https://private.example/feed.json"}\n',
};

/** A local bare repository standing in for the Backend. `records: null` and no files leaves it empty. */
function createBackend({ records = [], files = OTHER_FILES, name = 'remote.git' } = {}) {
  const root = temp('seed-backend-');
  const remote = join(root, name).replaceAll('\\', '/');
  git(['init', '-q', '--bare', '-b', 'main', remote], root);
  const commit = (changes, factRecords) => {
    const dir = join(temp('seed-writer-'), 'clone');
    git(['clone', '-q', remote, dir], root);
    git(['checkout', '-q', '-B', 'main'], dir);
    if (factRecords) writeFactsFolder(join(dir, FACTS_DIR), factsMap(factRecords));
    write(dir, changes);
    git(['add', '-A'], dir);
    git(['commit', '-q', '-m', 'start'], dir);
    git(['push', '-q', 'origin', 'main'], dir);
  };
  if (records !== null) commit(files, records);
  else if (Object.keys(files).length) commit(files);
  return {
    remote,
    commit,
    head: () => git(['for-each-ref', '--format=%(objectname)', 'refs/heads/main'], remote),
    show: (path) => git(['show', `main:${path}`], remote),
    tracked: () => git(['ls-tree', '-r', '--name-only', 'main'], remote).split('\n'),
    facts: () => {
      const dir = join(temp('seed-reader-'), 'clone');
      git(['clone', '-q', remote, dir], root);
      return readFacts(join(dir, FACTS_DIR));
    },
  };
}

/** A temporary repository folder: the local seed's state, and repo.json as the last seed saved it. */
function project({ local, files = {}, entries = [] } = {}) {
  const root = temp('seed-project-');
  const stateDir = join(root, '.cache', '_state');
  mkdirSync(stateDir, { recursive: true });
  if (local) writeFactsFolder(join(stateDir, FACTS_DIR), factsMap(local));
  write(stateDir, files);
  write(root, { '.cache/repo.json': JSON.stringify({ apps: entries.map((url) => ({ downloadURL: url })) }) });
  return { root, stateDir, facts: () => readFacts(join(stateDir, FACTS_DIR)) };
}

/** Runs the CLI in `place` against `backend`, with BACKEND_REPO set unless `env` says otherwise. */
async function run(argv, place, backend, env = {}) {
  const printed = [];
  const code = await main(argv, {
    out: (line) => printed.push(line), err: (line) => printed.push(line),
    root: place.root, backendURL: () => backend.remote,
    env: { ...identity, BACKEND_REPO: 'owner/backend', ...env },
  });
  return { code, text: printed.join('\n') };
}

// Stops the seed right after the merge, before it reads any IPA.
const seedMergeOnly = ['seed', '--aggregate', join(tmpdir(), 'no-such-aggregate.json')];

test('BACKEND_REPO comes from the environment or .env and names a GitHub repository', () => {
  const envFile = join(temp('seed-env-'), '.env');
  const load = (env) => loadBackend({ env, envFile });
  assert.deepEqual(load({ BACKEND_REPO: 'owner/backend' }), { repo: 'owner/backend', url: 'https://github.com/owner/backend.git' });
  assert.equal(load({ BACKEND_REPO: ' Some-Owner/a.repo_1 ' }).repo, 'Some-Owner/a.repo_1');
  assert.throws(() => load({}), (error) => error instanceof ConfigError && /BACKEND_REPO is not set/.test(error.message));
  writeFileSync(envFile, '# local only\r\nBACKEND_REPO=owner/from-file\r\n');
  assert.equal(load({}).repo, 'owner/from-file');
  assert.equal(load({ BACKEND_REPO: '' }).repo, 'owner/from-file');
  assert.equal(load({ BACKEND_REPO: 'owner/from-env' }).repo, 'owner/from-env', 'the environment wins');
  // What Windows PowerShell 5.1 writes: `Set-Content -Encoding utf8` adds a BOM, `>` writes UTF-16.
  writeFileSync(envFile, '\uFEFFBACKEND_REPO="owner/bom"\r\n');
  assert.equal(load({}).repo, 'owner/bom');
  writeFileSync(envFile, '\uFEFFBACKEND_REPO=owner/utf16\r\n', 'utf16le');
  assert.equal(load({}).repo, 'owner/utf16');
});

test('a malformed BACKEND_REPO is refused without repeating it', () => {
  const envFile = join(temp('seed-env-'), '.env');
  for (const value of ['secretname', 'https://github.com/owner/secretname', 'owner/secretname.git', 'owner/secretname/x', 'owner /secretname', 'owner/..', '-owner/secretname']) {
    assert.throws(
      () => loadBackend({ env: { BACKEND_REPO: value }, envFile }),
      (error) => error instanceof ConfigError && /BACKEND_REPO must be owner\/name/.test(error.message) && !error.message.includes('secretname'),
      value,
    );
  }
});

test('every seed command stops on a missing or malformed BACKEND_REPO, before any git call', async () => {
  const backend = createBackend();
  const before = backend.head();
  for (const argv of [seedMergeOnly, ['seed-download'], ['seed-upload']]) {
    for (const [value, message] of [[undefined, /BACKEND_REPO is not set/], ['not-a-repository', /BACKEND_REPO must be owner\/name/]]) {
      const place = project({ local: [ok('https://a/1.ipa', '2026-12-22')] });
      const trace = join(place.root, 'git-trace.log');
      const { code, text } = await run(argv, place, backend, { BACKEND_REPO: value, GIT_TRACE: trace });
      assert.equal(code, 1, argv[0]);
      assert.match(text, message, argv[0]);
      assert.equal(existsSync(trace), false, `${argv[0]} ran git`);
      assert.equal(existsSync(join(place.root, '.cache', 'backend')), false);
    }
  }
  assert.equal(backend.head(), before);
  const place = project();
  const trace = join(place.root, 'git-trace.log');
  await run(['seed-download'], place, backend, { GIT_TRACE: trace });
  assert.equal(existsSync(trace), true, 'the trace does see git calls');
});

test('seed --no-download needs no BACKEND_REPO and makes no git call', async () => {
  const place = project({ local: [ok('https://a/1.ipa', '2026-12-22')] });
  const trace = join(place.root, 'git-trace.log');
  const { text } = await run([...seedMergeOnly, '--no-download'], place, createBackend(), { BACKEND_REPO: undefined, GIT_TRACE: trace });
  assert.doesNotMatch(text, /BACKEND_REPO|Merged/);
  assert.equal(existsSync(trace), false);
  assert.equal(existsSync(join(place.root, '.cache', 'backend')), false);
});

test('seed first merges the Backend into the local state, record by record', async () => {
  const backend = createBackend({
    records: [
      ok('https://a/1.ipa', '2026-12-25'),
      ok('https://a/older.ipa', '2026-12-20'),
      ok('https://a/gone.ipa', '2026-12-20', { missingSince: '2026-12-01' }),
      failed('https://a/failed.ipa', '2026-12-24', { tries: 2 }),
      ok('https://fastsign.dev/d/NEW/2.ipa', '2026-12-25'),
    ],
  });
  const place = project({
    local: [
      ok('https://a/1.ipa', '2026-12-22'),
      ok('https://a/older.ipa', '2026-12-24'),
      ok('https://a/gone.ipa', '2026-12-20'),
      failed('https://a/failed.ipa', '2026-12-20', { tries: 1 }),
      ok('https://a/local.ipa', '2026-12-22'),
      ok('https://fastsign.dev/d/OLD/2.ipa', '2026-12-20'),
    ],
  });
  const before = backend.head();
  const { text } = await run(seedMergeOnly, place, backend);
  assert.match(text, /Merged 5 IPA records from the Backend \(now 6\)\./);
  const facts = place.facts();
  assert.equal(facts.size, 6, 'an old and a new token are one record');
  assert.equal(facts.get('https://a/1.ipa').checkedAt, '2026-12-25', 'the newer Backend record wins');
  assert.equal(facts.get('https://a/older.ipa').checkedAt, '2026-12-24', 'the newer local record wins');
  assert.equal(facts.get('https://a/gone.ipa').missingSince, '2026-12-01', 'on a tie the Backend\'s copy wins');
  assert.equal(facts.get('https://a/failed.ipa').tries, 2);
  assert.ok(facts.has('https://a/local.ipa'), 'a local-only record is kept');
  assert.equal(backend.head(), before, 'nothing is pushed');
});

test('download brings bridges.json down, and never hosts.json, avatars or the registry', async () => {
  const backend = createBackend({ records: [ok('https://a/1.ipa', '2026-12-25')] });
  const mine = '{"version":1,"unreachable":{"home.example":{}}}\n';
  const place = project({ files: { 'hosts.json': mine, 'bridges.json': 'stale' } });
  const { code, text } = await run(['seed-download'], place, backend);
  assert.equal(code, 0);
  assert.match(text, /now hold 1 IPAs/);
  assert.deepEqual(readdirSync(place.stateDir).sort(), ['bridges.json', 'hosts.json', FACTS_DIR]);
  assert.equal(readFileSync(join(place.stateDir, 'hosts.json'), 'utf8'), mine);
  assert.equal(readFileSync(join(place.stateDir, 'bridges.json'), 'utf8'), OTHER_FILES['bridges.json']);
  const fresh = project();
  await run(['seed-download'], fresh, backend);
  assert.deepEqual(readdirSync(fresh.stateDir).sort(), ['bridges.json', FACTS_DIR], 'no hosts.json or avatars arrive');
});

test('download moves an old single-file store, local or in the Backend, into the folder', async () => {
  const backend = createBackend({ records: null, files: { ...OTHER_FILES, 'ipa-facts.jsonl': lines(ok('https://a/1.ipa', '2026-12-25')) } });
  const place = project({ files: { 'ipa-facts.jsonl': lines(ok('https://a/local.ipa', '2026-12-22')) } });
  const { code } = await run(['seed-download'], place, backend);
  assert.equal(code, 0);
  assert.equal(existsSync(join(place.stateDir, 'ipa-facts.jsonl')), false);
  assert.equal(place.facts().size, 2);
});

test('a Backend with no IPA records yet is said so, and the local store is kept', async () => {
  const backend = createBackend({ records: null, files: {} });
  const place = project({ local: [ok('https://a/local.ipa', '2026-12-22')] });
  const downloaded = await run(['seed-download'], place, backend);
  assert.equal(downloaded.code, 0);
  assert.match(downloaded.text, /The Backend has no IPA records yet\./);
  const seeded = await run(seedMergeOnly, place, backend);
  assert.match(seeded.text, /The Backend has no IPA records yet; seeding from the local store\./);
  assert.equal(place.facts().size, 1);
});

test('an unreachable Backend does not stop the seed, and its name is never printed', async () => {
  const unreachable = { remote: join(temp('seed-gone-'), 'owner', 'backend.git').replaceAll('\\', '/') };
  const place = project({ local: [ok('https://a/1.ipa', '2026-12-22')] });
  const kept = await run(seedMergeOnly, place, unreachable);
  assert.match(kept.text, /Could not merge IPA records from the Backend \(git clone .*\); continuing from the local store\./s);
  assert.doesNotMatch(kept.text, /owner\/backend/i);
  assert.equal(place.facts().size, 1);
  const empty = await run(seedMergeOnly, project(), unreachable);
  assert.match(empty.text, /the local store is empty, starting from scratch/);
  for (const argv of [['seed-download'], ['seed-upload', '--force']]) {
    const { code, text } = await run(argv, place, unreachable);
    assert.equal(code, 1, argv[0]);
    assert.match(text, /Error: git clone/);
    assert.doesNotMatch(text, /owner\/backend/i);
  }
});

test('the merge at the start of a seed never throws, and gives git time to clone', () => {
  const messages = [];
  let seen;
  const stateDir = temp('seed-state-');
  const result = mergeBackendState({ backend: { repo: 'owner/backend', url: 'x' }, backendDir: 'x', stateDir, log: (m) => messages.push(m), download: (options) => {
    seen = options.timeoutMs;
    throw new Error('git fetch failed: no answer in 300 s');
  } });
  assert.deepEqual(result, { merged: false, records: null });
  assert.equal(seen, BACKEND_TIMEOUT_MS);
  assert.ok(BACKEND_TIMEOUT_MS >= 5 * 60_000);
  assert.match(messages.join('\n'), /Could not merge .*no answer in 300 s.*starting from scratch/);
});

test('upload merges the facts into the Backend and moves nothing else', async () => {
  const backend = createBackend({ records: [ok('https://a/1.ipa', '2026-12-22'), ok('https://a/gone.ipa', '2026-12-20', { missingSince: '2026-12-01' })] });
  const place = project({
    local: [ok('https://a/1.ipa', '2026-12-25'), ok('https://a/new.ipa', '2026-12-25'), ok('https://a/gone.ipa', '2026-12-20')],
    files: { 'hosts.json': 'home hosts', 'avatars/github-home.png': 'home picture', 'bridges.json': 'edited here', 'variants.json': 'local registry' },
  });
  const first = await run(['seed-upload'], place, backend);
  assert.equal(first.code, 0, first.text);
  assert.match(first.text, /Uploaded: the Backend now holds 3 IPA records\./);
  const facts = backend.facts();
  assert.equal(facts.get('https://a/1.ipa').checkedAt, '2026-12-25');
  assert.equal(facts.get('https://a/gone.ipa').missingSince, '2026-12-01', 'on a tie the Backend\'s copy wins');
  assert.ok(facts.has('https://a/new.ipa'));
  for (const [path, content] of Object.entries(OTHER_FILES)) assert.equal(backend.show(path), content.trim(), path);
  assert.deepEqual(backend.tracked().filter((path) => !path.startsWith(`${FACTS_DIR}/`)), Object.keys(OTHER_FILES).sort());
  assert.equal(readFileSync(join(place.stateDir, 'hosts.json'), 'utf8'), 'home hosts');
  assert.doesNotMatch(first.text, /owner\/backend/i);

  const head = backend.head();
  const again = await run(['seed-upload'], place, backend);
  assert.equal(again.code, 0, again.text);
  assert.match(again.text, /Nothing to push/);
  assert.equal(backend.head(), head);
});

test('upload and download carry the Entry archive: the union, with the newer lastSeen per key', async () => {
  const archived = (dir, date, ...urls) => {
    const archive = openArchive(join(dir, ENTRY_ARCHIVE_DIR));
    urls.forEach((url, position) => archive.add({ downloadURL: url }, { input: 'aggregate', position, date }));
  };
  const lineMap = (dir) => new Map([...openArchive(join(dir, ENTRY_ARCHIVE_DIR)).lines].sort(([a], [b]) => (a < b ? -1 : 1)));
  const written = temp('seed-entries-');
  archived(written, '2026-12-20', 'https://a/backend.ipa', 'https://a/newer-here.ipa');
  archived(written, '2026-12-24', 'https://fastsign.dev/d/NEW/1.ipa');
  const backend = createBackend({ records: [ok('https://a/1.ipa', '2026-12-22')] });
  const shards = readdirSync(join(written, ENTRY_ARCHIVE_DIR));
  backend.commit(Object.fromEntries(shards.map((name) => [`${ENTRY_ARCHIVE_DIR}/${name}`, readFileSync(join(written, ENTRY_ARCHIVE_DIR, name), 'utf8')])));

  const place = project({ local: [ok('https://a/1.ipa', '2026-12-25')] });
  archived(place.stateDir, '2026-12-21', 'https://a/local.ipa', 'https://fastsign.dev/d/OLD/1.ipa');
  archived(place.stateDir, '2026-12-23', 'https://a/newer-here.ipa');
  // The local archive holds Entries whose IPAs this seed never tried.
  const uploaded = await run(['seed-upload', '--force'], place, backend);
  assert.equal(uploaded.code, 0, uploaded.text);

  const other = project();
  const downloaded = await run(['seed-download'], other, backend);
  assert.equal(downloaded.code, 0, downloaded.text);
  const lines = lineMap(other.stateDir);
  assert.deepEqual([...lines.keys()], ['https://a/backend.ipa', 'https://a/local.ipa', 'https://a/newer-here.ipa', 'https://fastsign.dev/d/*/1.ipa']);
  assert.equal(lines.get('https://a/newer-here.ipa').lastSeen, '2026-12-23', 'the newer local line');
  assert.equal(lines.get('https://a/newer-here.ipa').firstSeen, '2026-12-20');
  assert.equal(lines.get('https://fastsign.dev/d/*/1.ipa').entry.downloadURL, 'https://fastsign.dev/d/NEW/1.ipa', 'the newer Backend line');

  // The computer that uploaded ends up with the same archive as the fresh clone.
  assert.equal((await run(['seed-download'], place, backend)).code, 0);
  assert.deepEqual(lineMap(place.stateDir), lines);
});

test('upload refuses while an archived Entry\'s IPA was never attempted, unless its origin is excluded', async () => {
  const backend = createBackend();
  const place = project({ local: [ok('https://a/1.ipa', '2026-12-25')], entries: ['https://a/1.ipa'] });
  const archive = openArchive(join(place.stateDir, ENTRY_ARCHIVE_DIR));
  const listed = { input: 'aggregate', position: 0, date: '2026-12-20' };
  archive.add({ downloadURL: 'https://a/1.ipa' }, listed);
  const { excludedOrigins } = JSON.parse(readFileSync(new URL('../../config.json', import.meta.url), 'utf8'));
  if (excludedOrigins.length) archive.add({ downloadURL: `https://${excludedOrigins[0].replace(/^host:/, '')}/x.ipa` }, listed);
  archive.add({ downloadURL: 'https://a/dropped.ipa' }, listed);
  const refused = await run(['seed-upload'], place, backend);
  assert.equal(refused.code, 1);
  assert.match(refused.text, /1 IPAs were never attempted/);
});

test('upload refuses a Backend that has no variants.json', async () => {
  const unfilled = [
    createBackend({ records: null, files: {} }),
    createBackend({ records: [ok('https://a/1.ipa', '2026-12-22')], files: { 'hosts.json': '{}' } }),
  ];
  for (const backend of unfilled) {
    const before = backend.head();
    const { code, text } = await run(['seed-upload', '--force'], project({ local: [ok('https://a/new.ipa', '2026-12-25')] }), backend);
    assert.equal(code, 1);
    assert.match(text, /no variants\.json.*Nothing was uploaded/);
    assert.equal(backend.head(), before);
  }
});

test('upload refuses while IPAs were never attempted, unless forced', async () => {
  const backend = createBackend();
  const place = project({ local: [ok('https://a/1.ipa', '2026-12-25')], entries: ['https://a/1.ipa', 'https://a/unread.ipa'] });
  const before = backend.head();
  const refused = await run(['seed-upload'], place, backend);
  assert.equal(refused.code, 1);
  assert.match(refused.text, /1 IPAs were never attempted.*--force/);
  assert.equal(backend.head(), before);
  assert.equal((await run(['seed-upload', '--force'], place, backend)).code, 0);
  assert.notEqual(backend.head(), before);
});

test('upload needs a local store in its folder form', async () => {
  const backend = createBackend();
  const nothing = await run(['seed-upload'], project(), backend);
  assert.equal(nothing.code, 1);
  assert.match(nothing.text, /Nothing to upload.*npm run seed/);
  const old = project({ files: { 'ipa-facts.jsonl': lines(ok('https://a/1.ipa', '2026-12-22')) } });
  const refused = await run(['seed-upload'], old, backend);
  assert.equal(refused.code, 1);
  assert.match(refused.text, /Run "npm run seed" once first/);
  assert.ok(existsSync(join(old.stateDir, 'ipa-facts.jsonl')), 'and is left as it is');
});

test('upload moves an old single-file store in the Backend into the folder, keeping its records', async () => {
  const backend = createBackend({ records: null, files: { ...OTHER_FILES, 'ipa-facts.jsonl': lines(ok('https://a/old.ipa', '2026-12-25')) } });
  const { code, text } = await run(['seed-upload'], project({ local: [ok('https://a/new.ipa', '2026-12-26')] }), backend);
  assert.equal(code, 0, text);
  assert.ok(!backend.tracked().includes('ipa-facts.jsonl'));
  assert.deepEqual([...backend.facts().values()].map((r) => r.url).sort(), ['https://a/new.ipa', 'https://a/old.ipa']);
});

test('a rejected upload does not name the Backend', async () => {
  const backend = createBackend({ name: 'owner/backend.git' });
  const hook = join(backend.remote, 'hooks', 'pre-receive');
  writeFileSync(hook, '#!/bin/sh\nexit 1\n');
  chmodSync(hook, 0o755);
  const { code, text } = await run(['seed-upload'], project({ local: [ok('https://a/new.ipa', '2026-12-25')] }), backend);
  assert.equal(code, 1);
  assert.match(text, /Could not push the state/);
  assert.doesNotMatch(text, /owner\/backend/i);
});

test('no seed command writes _state, or anything else, to publish', async () => {
  // A checkout of this project as it was before the move: origin's publish branch holds site/ only.
  const origin = join(temp('seed-origin-'), 'origin.git');
  git(['init', '-q', '--bare', '-b', 'main', origin], dirname(origin));
  const place = project({ local: [ok('https://a/new.ipa', '2026-12-25')] });
  git(['init', '-q', '-b', 'main'], place.root);
  write(place.root, { '.gitignore': '.cache/\n', 'README.md': 'x' });
  git(['add', '.'], place.root);
  git(['commit', '-q', '-m', 'main'], place.root);
  git(['remote', 'add', 'origin', origin], place.root);
  git(['push', '-q', 'origin', 'main'], place.root);
  git(['checkout', '-q', '--orphan', 'publish'], place.root);
  git(['rm', '-r', '-f', '-q', '.'], place.root);
  write(place.root, { 'site/index.json': '{}' });
  git(['add', 'site'], place.root);
  git(['commit', '-q', '-m', 'publish'], place.root);
  git(['push', '-q', 'origin', 'publish'], place.root);
  git(['checkout', '-q', '-f', 'main'], place.root);
  const refs = () => [origin, place.root].map((dir) => git(['for-each-ref', '--format=%(refname) %(objectname)'], dir));
  const before = refs();

  const backend = createBackend();
  await run(seedMergeOnly, place, backend);
  assert.equal((await run(['seed-upload'], place, backend)).code, 0);
  assert.equal((await run(['seed-download'], place, backend)).code, 0);
  assert.ok(backend.facts().has('https://a/new.ipa'), 'the upload went to the Backend');
  assert.ok(backend.tracked().every((path) => !path.startsWith('_state/')));
  assert.deepEqual(refs(), before);
  assert.equal(git(['worktree', 'list'], place.root).split('\n').length, 1);
});

test('backend.js is the only code that runs git, so no command can reach publish on its own', () => {
  const src = fileURLToPath(new URL('../../src', import.meta.url));
  const running = readdirSync(src, { recursive: true })
    .filter((name) => name.endsWith('.js') && readFileSync(join(src, name), 'utf8').includes('node:child_process'))
    .map((name) => name.replaceAll('\\', '/'));
  assert.deepEqual(running.sort(), ['backend.js', 'page/write.js']); // page/write.js runs Tailwind
});

// BACKEND_DIR: the seed commands use the user's own clone of the Backend.

/** Keeps git off the network, whatever remote a test's clone names. */
const OFFLINE = { GIT_ALLOW_PROTOCOL: 'file' };

/** A clone of `backend` as the user would have made it. */
function userClone(backend, dir = join(temp('seed-own-'), 'backend-clone')) {
  git(['clone', '-q', backend.remote, dir], tmpdir());
  return dir;
}

const runWith = (argv, place, backend, dir, env = {}) => run(argv, place, backend, { ...OFFLINE, BACKEND_DIR: dir, ...env });
const originOf = (dir) => git(['config', '--get', 'remote.origin.url'], dir);
const NEW = [ok('https://a/new.ipa', '2026-12-25')];

test('BACKEND_DIR comes from the environment or .env, relative to the folder of .env', () => {
  const root = temp('seed-env-');
  const envFile = join(root, '.env');
  const load = (env) => loadBackend({ env: { BACKEND_REPO: 'owner/backend', ...env }, envFile });
  assert.equal('dir' in load({}), false);
  assert.equal('dir' in load({ BACKEND_DIR: ' ' }), false);
  writeFileSync(envFile, 'BACKEND_DIR=../backend-clone\r\n');
  assert.equal(load({}).dir, resolve(root, '..', 'backend-clone'));
  const absolute = resolve(root, 'elsewhere');
  assert.equal(load({ BACKEND_DIR: absolute }).dir, absolute, 'the environment wins');
});

test('only a GitHub remote of the same owner/name is the Backend', () => {
  for (const url of [
    'https://github.com/owner/backend', 'https://github.com/owner/backend.git', 'https://user:token@github.com/Owner/Backend.git',
    'git@github.com:owner/backend', 'git@github.com:OWNER/backend.git', 'ssh://git@github.com/owner/backend', 'ssh://git@github.com/owner/backend.git/',
  ]) assert.equal(namesGitHubRepo(url, 'owner/backend'), true, url);
  for (const url of [
    'https://github.com/owner/backend-2', 'https://github.com/other/backend', 'https://github.com/owner/backend/x',
    'https://gitlab.com/owner/backend', 'https://github.com.example.com/owner/backend', 'https://example.com/?u=@github.com/owner/backend',
    'git@example.com:owner/backend', 'git://github.com/owner/backend', '/home/me/owner/backend', '', null,
  ]) assert.equal(namesGitHubRepo(url, 'owner/backend'), false, String(url));
});

test('with BACKEND_DIR the seed commands use that clone and never clone their own', async () => {
  const backend = createBackend({ records: [ok('https://a/1.ipa', '2026-12-25')] });
  const place = project({ local: NEW });
  const dir = userClone(backend, join(place.root, '..', `${basename(place.root)}-clone`));
  writeFileSync(join(place.root, '.env'), `BACKEND_DIR=../${basename(dir)}\n`);
  writeFileSync(join(dir, 'notes.txt'), 'mine');
  backend.commit({}, [ok('https://a/1.ipa', '2026-12-25'), ok('https://a/later.ipa', '2026-12-26')]);

  const env = { ...OFFLINE };
  const seeded = await run(seedMergeOnly, place, backend, env);
  assert.match(seeded.text, /Merged 2 IPA records from the Backend \(now 3\)\./);
  const downloaded = await run(['seed-download'], place, backend, env);
  assert.equal(downloaded.code, 0, downloaded.text);
  const uploaded = await run(['seed-upload'], place, backend, env);
  assert.equal(uploaded.code, 0, uploaded.text);
  assert.ok(backend.facts().has('https://a/new.ipa'));
  assert.equal(existsSync(join(place.root, '.cache', 'backend')), false);
  assert.equal(originOf(dir), backend.remote);
  assert.equal(readFileSync(join(dir, 'notes.txt'), 'utf8'), 'mine', 'a file that is not a state file is left alone');
  assert.equal(git(['status', '--porcelain', '--untracked-files=no'], dir), '');
});

test('an SSH or HTTPS GitHub origin is used as it is, never rewritten', async () => {
  for (const origin of ['git@github.com:Owner/Backend.git', 'ssh://git@github.com/owner/backend', 'https://github.com/owner/backend']) {
    const backend = createBackend();
    const dir = userClone(backend);
    // git's own rewrite stands in for GitHub: the clone's config still names GitHub.
    git(['config', `url.${backend.remote}.insteadOf`, origin], dir);
    git(['remote', 'set-url', 'origin', origin], dir);
    const { code, text } = await runWith(['seed-upload'], project({ local: NEW }), backend, dir);
    assert.equal(code, 0, `${origin}: ${text}`);
    assert.ok(backend.facts().has('https://a/new.ipa'), origin);
    assert.equal(originOf(dir), origin);
  }
});

test('a BACKEND_DIR that is not a clone of the Backend stops every command before any network call', async () => {
  const backend = createBackend({ name: 'owner/backend.git' });
  const before = backend.head();
  const plain = temp('seed-plain-');
  const elsewhere = userClone(createBackend());
  const pushesElsewhere = userClone(backend);
  git(['config', 'remote.origin.pushurl', 'https://github.com/owner/public.git'], pushesElsewhere);
  const cases = [
    [join(plain, 'missing'), /BACKEND_DIR .*does not exist/],
    [plain, /BACKEND_DIR is not a git clone/],
    [elsewhere, /BACKEND_DIR is not a clone of the repository BACKEND_REPO names/],
    [pushesElsewhere, /BACKEND_DIR is not a clone of the repository BACKEND_REPO names/],
  ];
  for (const argv of [seedMergeOnly, ['seed-download'], ['seed-upload']]) {
    for (const [dir, message] of cases) {
      const place = project({ local: NEW });
      const trace = join(place.root, 'git-trace.log');
      const { code, text } = await runWith(argv, place, backend, dir, { GIT_TRACE: trace });
      assert.equal(code, 1, `${argv[0]}: ${text}`);
      assert.match(text, message, argv[0]);
      assert.doesNotMatch(text, /owner\/backend|continuing from the local store/i);
      if (existsSync(trace)) assert.doesNotMatch(readFileSync(trace, 'utf8'), /built-in: git .*\b(clone|fetch|push|ls-remote)\b/);
      assert.equal(existsSync(join(place.root, '.cache', 'backend')), false);
    }
  }
  assert.equal(existsSync(join(plain, 'missing')), false);
  assert.equal(backend.head(), before);
});

test('uncommitted changes in BACKEND_DIR stop every command, and are kept', async () => {
  const backend = createBackend();
  const changes = [
    ['bridges.json', (dir) => write(dir, { 'bridges.json': 'edited here' })],
    ['variants.json', (dir) => { write(dir, { 'variants.json': 'staged edit' }); git(['add', 'variants.json'], dir); }],
    ['avatars/github-new.png', (dir) => write(dir, { 'avatars/github-new.png': 'untracked state file' })],
  ];
  for (const [path, change] of changes) {
    const dir = userClone(backend);
    change(dir);
    const content = readFileSync(join(dir, path), 'utf8');
    for (const argv of [seedMergeOnly, ['seed-download'], ['seed-upload']]) {
      const { code, text } = await runWith(argv, project({ local: NEW }), backend, dir);
      assert.equal(code, 1, `${argv[0]} ${path}: ${text}`);
      assert.match(text, /BACKEND_DIR has uncommitted changes/);
      assert.ok(text.includes(path), text);
      assert.equal(readFileSync(join(dir, path), 'utf8'), content, `${argv[0]} kept ${path}`);
    }
  }
});

test('commits in BACKEND_DIR that were never pushed stop the command, and are kept', async () => {
  const backend = createBackend();
  for (const detached of [false, true]) {
    const dir = userClone(backend);
    if (detached) git(['checkout', '-q', '--detach'], dir);
    write(dir, { 'bridges.json': 'edited here' });
    git(['commit', '-q', '-a', '-m', 'not pushed'], dir);
    const head = git(['rev-parse', 'HEAD'], dir);
    const { code, text } = await runWith(['seed-download'], project(), backend, dir);
    assert.equal(code, 1, text);
    assert.match(text, /BACKEND_DIR has commits that were never pushed/);
    assert.equal(git(['rev-parse', 'HEAD'], dir), head);
  }
});

test('the seed leaves BACKEND_DIR clean, after a download that moves an old store and after a rejected upload', async () => {
  const clean = (dir) => {
    assert.equal(git(['status', '--porcelain', '--untracked-files=all'], dir), '');
    assert.equal(git(['rev-parse', 'HEAD'], dir), git(['rev-parse', 'origin/main'], dir));
  };
  const old = createBackend({ records: null, files: { ...OTHER_FILES, 'ipa-facts.jsonl': lines(ok('https://a/1.ipa', '2026-12-25')) } });
  const oldClone = userClone(old);
  const place = project();
  for (let time = 0; time < 2; time += 1) {
    const { code, text } = await runWith(['seed-download'], place, old, oldClone);
    assert.equal(code, 0, text);
    clean(oldClone);
  }
  assert.equal(place.facts().size, 1);

  const backend = createBackend({ name: 'owner/backend.git' });
  const dir = userClone(backend);
  const hook = join(backend.remote, 'hooks', 'pre-receive');
  writeFileSync(hook, '#!/bin/sh\nexit 1\n');
  chmodSync(hook, 0o755);
  const local = project({ local: NEW });
  const rejected = await runWith(['seed-upload'], local, backend, dir);
  assert.equal(rejected.code, 1);
  assert.match(rejected.text, /Could not push the state/);
  assert.doesNotMatch(rejected.text, /owner\/backend/i);
  clean(dir);
  rmSync(hook);
  assert.equal((await runWith(['seed-upload'], local, backend, dir)).code, 0);
});

test('a BACKEND_DIR cloned with line-ending conversion still moves state byte for byte', async () => {
  const bridges = '{\n"slug":"https://private.example/feed.json"\n}\n';
  const backend = createBackend({ records: [ok('https://a/1.ipa', '2026-12-25')], files: { ...OTHER_FILES, 'bridges.json': bridges } });
  const dir = join(temp('seed-crlf-'), 'backend-clone');
  execFileSync('git', ['clone', '-q', '-c', 'core.autocrlf=true', backend.remote, dir], { stdio: 'ignore' });
  assert.match(readFileSync(join(dir, 'bridges.json'), 'utf8'), /\r\n/);
  // As in a clone made long ago: git knows the files are unchanged without reading them again.
  const past = new Date(Date.now() - 3_600_000);
  for (const path of backend.tracked()) utimesSync(join(dir, path), past, past);
  execFileSync('git', ['update-index', '--refresh'], { cwd: dir, stdio: 'ignore' });

  const place = project({ local: NEW });
  const downloaded = await runWith(['seed-download'], place, backend, dir);
  assert.equal(downloaded.code, 0, downloaded.text);
  assert.equal(readFileSync(join(place.stateDir, 'bridges.json'), 'utf8'), bridges);
  const uploaded = await runWith(['seed-upload'], place, backend, dir);
  assert.equal(uploaded.code, 0, uploaded.text);
  for (const path of backend.tracked()) assert.doesNotMatch(backend.show(path), /\r/, path);
});

test('seed commits in BACKEND_DIR use the identity git resolves in this repository\'s folder', async () => {
  const globalConfig = join(temp('seed-global-'), 'gitconfig');
  writeFileSync(globalConfig, '[user]\n\tname = Global Name\n\temail = global@example.invalid\n');
  const isolated = {
    GIT_CONFIG_GLOBAL: globalConfig, GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: undefined, GIT_AUTHOR_EMAIL: undefined, GIT_COMMITTER_NAME: undefined, GIT_COMMITTER_EMAIL: undefined,
  };
  const author = async ({ local = {}, env = {} }) => {
    const backend = createBackend();
    const dir = userClone(backend);
    git(['config', 'user.name', 'Clone Name'], dir);
    const place = project({ local: NEW });
    git(['init', '-q', '-b', 'main'], place.root);
    for (const [key, value] of Object.entries(local)) git(['config', key, value], place.root);
    const configs = () => [globalConfig, join(dir, '.git', 'config'), join(place.root, '.git', 'config')].map((file) => readFileSync(file, 'utf8'));
    const before = configs();
    const { code, text } = await runWith(['seed-upload'], place, backend, dir, { ...isolated, ...env });
    assert.equal(code, 0, text);
    assert.deepEqual(configs(), before, 'no git config is written');
    return git(['log', '-1', '--format=%an <%ae> / %cn <%ce>', 'main'], backend.remote);
  };
  assert.equal(await author({}), 'Global Name <global@example.invalid> / Global Name <global@example.invalid>');
  assert.equal(
    await author({ local: { 'user.name': 'Local Name', 'user.email': 'local@example.invalid' } }),
    'Local Name <local@example.invalid> / Local Name <local@example.invalid>',
  );
  assert.match(await author({ env: { GIT_AUTHOR_NAME: 'Env Name' } }), /^Env Name <global@example\.invalid> \/ Global Name /);
});

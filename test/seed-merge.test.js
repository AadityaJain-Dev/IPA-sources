import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { mergePublishFacts, seedUpload } from '../src/seed-upload.js';
import { openFactsStore, readFacts } from '../src/facts-store.js';

const env = { GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.invalid', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.invalid' };
const git = (args, cwd) => execFileSync('git', args, { cwd, env: { ...process.env, ...env }, encoding: 'utf8' }).trim();
const lines = (...records) => `${records.map((r) => JSON.stringify(r)).join('\n')}\n`;
const ok = (url, at) => ({ url, status: 'ok', lastTriedAt: at });

const parsed = (text) => text.split('\n').filter(Boolean).map((line) => JSON.parse(line));

/**
 * A local bare "origin", and a clone. Its publish branch holds the records of `publishText` as the store folder
 * _state/ipa-facts/, and `oldText` as the single file the store used to be.
 */
function setup(publishText, { oldText } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'seed-merge-'));
  const remote = join(root, 'remote.git');
  const repo = join(root, 'repo');
  git(['init', '-q', '--bare', remote], root);
  git(['init', '-q', '-b', 'main', repo], root);
  writeFileSync(join(repo, 'README.md'), 'x');
  git(['add', '.'], repo);
  git(['commit', '-q', '-m', 'init'], repo);
  git(['remote', 'add', 'origin', remote], repo);
  git(['push', '-q', 'origin', 'main'], repo);
  if (publishText !== undefined || oldText !== undefined) {
    git(['checkout', '-q', '--orphan', 'publish'], repo);
    git(['rm', '-rf', '-q', '.'], repo);
    mkdirSync(join(repo, '_state'));
    if (publishText !== undefined) {
      const store = openFactsStore(join(repo, '_state', 'ipa-facts'));
      for (const record of parsed(publishText)) store.append(record);
      store.compact();
    }
    if (oldText !== undefined) writeFileSync(join(repo, '_state', 'ipa-facts.jsonl'), oldText);
    git(['add', '.'], repo);
    git(['commit', '-q', '-m', 'publish'], repo);
    git(['push', '-q', 'origin', 'publish'], repo);
    git(['checkout', '-q', 'main'], repo);
  }
  const stateDir = join(repo, '.cache', '_state');
  mkdirSync(stateDir, { recursive: true });
  return { repo, stateDir };
}

test('an older local store is merged with a newer publish store before the seed reads anything', () => {
  const { repo, stateDir } = setup(lines(ok('https://a/1.ipa', '2026-12-25'), ok('https://a/2.ipa', '2026-12-25'), { url: 'https://a/3.ipa', status: 'ok', missingSince: '2026-12-01' }));
  writeFileSync(join(stateDir, 'ipa-facts.jsonl'), lines(ok('https://a/1.ipa', '2026-12-22'), ok('https://a/local.ipa', '2026-12-22')));
  const messages = [];
  const result = mergePublishFacts({ repoDir: repo, stateDir, env, log: (m) => messages.push(m) });
  assert.equal(result.merged, true);
  assert.equal(result.records, 4);
  const facts = readFacts(join(stateDir, 'ipa-facts'));
  assert.equal(facts.get('https://a/1.ipa').lastTriedAt, '2026-12-25', 'newer publish record wins');
  assert.ok(facts.has('https://a/local.ipa'), 'local-only record kept');
  assert.equal(facts.get('https://a/3.ipa').missingSince, '2026-12-01', 'missingSince comes along');
  assert.match(messages.join('\n'), /Merged 3 IPA records from origin\/publish \(now 4\)\./);
});

test('a newer local ok record survives an older publish record', () => {
  const { repo, stateDir } = setup(lines(ok('https://a/1.ipa', '2026-12-20')));
  writeFileSync(join(stateDir, 'ipa-facts.jsonl'), lines(ok('https://a/1.ipa', '2026-12-24')));
  mergePublishFacts({ repoDir: repo, stateDir, env });
  assert.equal(readFacts(join(stateDir, 'ipa-facts')).get('https://a/1.ipa').lastTriedAt, '2026-12-24');
});

test('with no reachable publish branch the seed continues from the local store and says so', () => {
  const { repo, stateDir } = setup(undefined);
  writeFileSync(join(stateDir, 'ipa-facts.jsonl'), lines(ok('https://a/1.ipa', '2026-12-22')));
  const messages = [];
  const result = mergePublishFacts({ repoDir: repo, stateDir, env, log: (m) => messages.push(m) });
  assert.equal(result.merged, false);
  assert.match(messages.join('\n'), /Could not merge/);
  assert.equal(readFacts(join(stateDir, 'ipa-facts')).size, 1);
  const broken = mergePublishFacts({ repoDir: join(repo, 'nope'), stateDir, env, log: (m) => messages.push(m) });
  assert.equal(broken.merged, false, 'a git failure does not stop the seed');
});

test('--no-download (noDownload) makes no git call', () => {
  let calls = 0;
  const result = mergePublishFacts({ repoDir: 'x', stateDir: 'y', noDownload: true, download: () => { calls += 1; } });
  assert.equal(calls, 0);
  assert.equal(result.merged, false);
});

test('a git call that fails or times out does not stop the seed, and the merge gives git a timeout', () => {
  const { repo, stateDir } = setup(undefined);
  writeFileSync(join(stateDir, 'ipa-facts.jsonl'), lines(ok('https://a/1.ipa', '2026-12-22')));
  const messages = [];
  const hung = () => { throw new Error('git ls-remote failed: timed out'); };
  const result = mergePublishFacts({ repoDir: repo, stateDir, git: hung, log: (m) => messages.push(m) });
  assert.equal(result.merged, false);
  assert.match(messages.join('\n'), /Could not merge IPA records from origin\/publish .*timed out.*continuing from the local store/);
  let seen;
  mergePublishFacts({ repoDir: repo, stateDir, download: (o) => { seen = o.timeoutMs; return { downloaded: 0, records: 1 }; } });
  assert.equal(seen, 30_000);
});

test('an empty local store with an unreachable branch says it is starting from scratch', () => {
  const { repo, stateDir } = setup(undefined);
  const messages = [];
  const result = mergePublishFacts({ repoDir: repo, stateDir, env, log: (m) => messages.push(m) });
  assert.equal(result.merged, false);
  assert.match(messages.join('\n'), /Could not merge .*local store is empty, starting from scratch/);
});

test('failed records: the newer attempt wins and keeps its own try count and retry time', () => {
  const failed = (at, tries, retry) => ({ url: 'https://a/1.ipa', status: 'failed', lastTriedAt: at, tries, retryAfter: retry });
  for (const [localAt, publishAt, winner] of [['2026-12-24', '2026-12-20', 'local'], ['2026-12-20', '2026-12-24', 'publish']]) {
    const { repo, stateDir } = setup(lines(failed(publishAt, 1, 'publish-retry')));
    writeFileSync(join(stateDir, 'ipa-facts.jsonl'), lines(failed(localAt, 2, 'local-retry')));
    mergePublishFacts({ repoDir: repo, stateDir, env });
    const record = readFacts(join(stateDir, 'ipa-facts')).get('https://a/1.ipa');
    assert.equal(record.retryAfter, `${winner}-retry`);
    assert.equal(record.tries, winner === 'local' ? 2 : 1);
  }
});

test('records that share a Facts key (an old and a new token) combine into one', () => {
  const { repo, stateDir } = setup(lines(ok('https://fastsign.dev/d/NEW/1.ipa', '2026-12-25')));
  writeFileSync(join(stateDir, 'ipa-facts.jsonl'), lines(ok('https://fastsign.dev/d/OLD/1.ipa', '2026-12-20')));
  const result = mergePublishFacts({ repoDir: repo, stateDir, env });
  assert.equal(result.records, 1);
  assert.equal(readFacts(join(stateDir, 'ipa-facts')).size, 1);
});

const local = (stateDir, ...records) => writeFileSync(join(stateDir, 'ipa-facts.jsonl'), lines(...records));

test('the merge moves an old local store into the folder', () => {
  const { repo, stateDir } = setup(lines(ok('https://a/1.ipa', '2026-12-25')));
  local(stateDir, ok('https://a/local.ipa', '2026-12-22'));
  mergePublishFacts({ repoDir: repo, stateDir, env });
  assert.deepEqual(readdirSync(stateDir), ['ipa-facts']);
  assert.equal(readFacts(join(stateDir, 'ipa-facts')).size, 2);
});

test('a publish branch still holding the old single file is merged from it', () => {
  const { repo, stateDir } = setup(undefined, { oldText: lines(ok('https://a/1.ipa', '2026-12-25'), ok('https://a/2.ipa', '2026-12-25')) });
  const result = mergePublishFacts({ repoDir: repo, stateDir, env });
  assert.deepEqual(result, { merged: true, records: 2 });
  assert.equal(readFacts(join(stateDir, 'ipa-facts')).size, 2);
});

test('a publish branch with both the folder and the old file: the folder is used and the old file reported', () => {
  const { repo, stateDir } = setup(lines(ok('https://a/1.ipa', '2026-12-25')), { oldText: lines(ok('https://a/stale.ipa', '2026-12-25')) });
  const messages = [];
  const result = mergePublishFacts({ repoDir: repo, stateDir, env, log: (m) => messages.push(m) });
  assert.equal(result.records, 1);
  assert.match(messages.join('\n'), /Left over: origin\/publish:_state\/ipa-facts\.jsonl/);
});

/** What the publish branch's _state/ holds after a fetch. */
const published = (repo, ...args) => {
  git(['fetch', '-q', 'origin', 'publish'], repo);
  return git(args, repo);
};

test('seed-upload moves an old store on the publish branch into the folder, keeping its records', () => {
  const { repo, stateDir } = setup(undefined, { oldText: lines(ok('https://a/old.ipa', '2026-12-25')) });
  openFactsStore(join(stateDir, 'ipa-facts')).append(ok('https://a/new.ipa', '2026-12-26'));
  const aggregateFile = join(repo, '.cache', 'repo.json');
  writeFileSync(aggregateFile, JSON.stringify({ apps: [] }));
  assert.deepEqual(seedUpload({ repoDir: repo, stateDir, aggregateFile, env }), { records: 2, pushed: true });
  assert.equal(published(repo, 'ls-tree', '--name-only', 'origin/publish:_state'), 'ipa-facts');
  const files = published(repo, 'ls-tree', '--name-only', 'origin/publish:_state/ipa-facts').split('\n');
  assert.equal(files.length, 16);
  const text = files.map((name) => git(['show', `origin/publish:_state/ipa-facts/${name}`], repo)).join('\n');
  assert.deepEqual(parsed(text).map((r) => r.url).sort(), ['https://a/new.ipa', 'https://a/old.ipa']);
});

test('seed-upload with a folder and an old local file uploads the folder and reports the file', () => {
  const { repo, stateDir } = setup(undefined);
  openFactsStore(join(stateDir, 'ipa-facts')).append(ok('https://a/new.ipa', '2026-12-26'));
  local(stateDir, ok('https://a/stale.ipa', '2026-12-22'));
  const aggregateFile = join(repo, '.cache', 'repo.json');
  writeFileSync(aggregateFile, JSON.stringify({ apps: [] }));
  const messages = [];
  assert.equal(seedUpload({ repoDir: repo, stateDir, aggregateFile, env, log: (m) => messages.push(m) }).records, 1);
  assert.match(messages.join('\n'), /Left over: .*ipa-facts\.jsonl/);
  assert.ok(existsSync(join(stateDir, 'ipa-facts.jsonl')));
});

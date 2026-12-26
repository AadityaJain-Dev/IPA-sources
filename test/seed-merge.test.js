import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { mergePublishFacts } from '../src/seed-upload.js';
import { readFactsFile } from '../src/facts-store.js';

const env = { GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.invalid', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.invalid' };
const git = (args, cwd) => execFileSync('git', args, { cwd, env: { ...process.env, ...env }, encoding: 'utf8' }).trim();
const lines = (...records) => `${records.map((r) => JSON.stringify(r)).join('\n')}\n`;
const ok = (url, at) => ({ url, status: 'ok', lastTriedAt: at });

/** A local bare "origin" whose publish branch holds `publishText` as _state/ipa-facts.jsonl, and a clone. */
function setup(publishText) {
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
  if (publishText !== undefined) {
    git(['checkout', '-q', '--orphan', 'publish'], repo);
    git(['rm', '-rf', '-q', '.'], repo);
    mkdirSync(join(repo, '_state'));
    writeFileSync(join(repo, '_state', 'ipa-facts.jsonl'), publishText);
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
  const facts = readFactsFile(join(stateDir, 'ipa-facts.jsonl'));
  assert.equal(facts.get('https://a/1.ipa').lastTriedAt, '2026-12-25', 'newer publish record wins');
  assert.ok(facts.has('https://a/local.ipa'), 'local-only record kept');
  assert.equal(facts.get('https://a/3.ipa').missingSince, '2026-12-01', 'missingSince comes along');
  assert.match(messages.join('\n'), /Merged 3 IPA records from origin\/publish \(now 4\)\./);
});

test('a newer local ok record survives an older publish record', () => {
  const { repo, stateDir } = setup(lines(ok('https://a/1.ipa', '2026-12-20')));
  writeFileSync(join(stateDir, 'ipa-facts.jsonl'), lines(ok('https://a/1.ipa', '2026-12-24')));
  mergePublishFacts({ repoDir: repo, stateDir, env });
  assert.equal(readFactsFile(join(stateDir, 'ipa-facts.jsonl')).get('https://a/1.ipa').lastTriedAt, '2026-12-24');
});

test('with no reachable publish branch the seed continues from the local store and says so', () => {
  const { repo, stateDir } = setup(undefined);
  writeFileSync(join(stateDir, 'ipa-facts.jsonl'), lines(ok('https://a/1.ipa', '2026-12-22')));
  const messages = [];
  const result = mergePublishFacts({ repoDir: repo, stateDir, env, log: (m) => messages.push(m) });
  assert.equal(result.merged, false);
  assert.match(messages.join('\n'), /Could not merge/);
  assert.equal(readFactsFile(join(stateDir, 'ipa-facts.jsonl')).size, 1);
  const broken = mergePublishFacts({ repoDir: join(repo, 'nope'), stateDir, env, log: (m) => messages.push(m) });
  assert.equal(broken.merged, false, 'a git failure does not stop the seed');
});

test('--no-download (noDownload) makes no git call', () => {
  let calls = 0;
  const result = mergePublishFacts({ repoDir: 'x', stateDir: 'y', noDownload: true, download: () => { calls += 1; } });
  assert.equal(calls, 0);
  assert.equal(result.merged, false);
});

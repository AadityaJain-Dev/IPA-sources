// How two copies of a pass store are merged (rule `newer`), how a pass's file folder follows its index
// (rule `follows`), and that the workflow's push and the seed commands' rules agree on both.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { STATE_FILES, MERGE_RULES, passStoreRows } from '../../src/state-files.js';
import { pullState, pushState } from '../../src/backend.js';
import { readPassStore } from '../../src/pass-store.js';
import { PASSES } from '../../src/pipeline.js';

const temp = () => mkdtempSync(join(tmpdir(), 'pass-state-'));
const write = (path, text) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
};
const ok = (key, checkedAt, extra = {}) => ({ key, status: 'ok', checkedAt, ...extra });
const failed = (key, checkedAt) => ({ key, status: 'failed', checkedAt, lastTriedAt: checkedAt, tries: 1 });
const jsonl = (...records) => records.map((r) => `${JSON.stringify(r)}\n`).join('');
const json = (...records) => `${JSON.stringify(Object.fromEntries(records.map(({ key, ...rest }) => [key, rest])), null, 1)}\n`;

/** Runs one rule on text versions (undefined = no file); returns the records of the result. */
function merge({ base, ours, theirs }) {
  const dir = temp();
  const paths = {};
  for (const [side, text] of Object.entries({ base, ours, theirs })) {
    paths[side] = join(dir, side);
    if (text !== undefined) writeFileSync(paths[side], text);
  }
  const out = join(dir, 'out');
  MERGE_RULES.newer({ ...paths, out });
  return { records: readPassStore(out), text: readFileSync(out, 'utf8') };
}

for (const [format, text] of [['jsonl', jsonl], ['json', json]]) {
  test(`newer (${format}): union by key, the newer checkedAt wins, an ok record beats a failure`, () => {
    const { records, text: out } = merge({
      ours: text(ok('a', '2026-12-20'), ok('newer-here', '2026-12-25', { n: 1 }), ok('good', '2026-12-01'), failed('bad', '2026-12-25')),
      theirs: text(ok('b', '2026-12-20'), ok('newer-here', '2026-12-21', { n: 2 }), failed('good', '2026-12-25'), failed('bad', '2026-12-20')),
    });
    assert.deepEqual([...records.keys()].sort(), ['a', 'b', 'bad', 'good', 'newer-here']);
    assert.equal(records.get('newer-here').n, 1);
    assert.equal(records.get('good').status, 'ok');
    assert.equal(records.get('bad').checkedAt, '2026-12-25');
    assert.equal(out.startsWith('{\n'), format === 'json', 'the result has the format of the copies');
  });
}

test('newer: a change or removal only one writer made stays', () => {
  const a = ok('a', '2026-12-20');
  const b = ok('b', '2026-12-20');
  const { records } = merge({ base: jsonl(a, b), ours: jsonl(a), theirs: jsonl({ ...a, tries: 1 }, b) });
  assert.deepEqual([...records.keys()], ['a']);
  assert.equal(records.get('a').tries, 1);
});

test('newer: with one side missing, the other is the result', () => {
  assert.equal(merge({ theirs: jsonl(ok('a', '2026-12-20')) }).records.size, 1);
  assert.equal(merge({ ours: json(ok('a', '2026-12-20')) }).records.size, 1);
});

test('newer: the journal of a .json store a crashed run left is merged too', () => {
  const dir = temp();
  const theirs = join(dir, 'store.json');
  writeFileSync(theirs, json(ok('a', '2026-12-20')));
  writeFileSync(`${theirs}.journal`, jsonl(ok('b', '2026-12-21')));
  const out = join(dir, 'out');
  MERGE_RULES.newer({ ours: join(dir, 'none'), theirs, out });
  assert.deepEqual([...readPassStore(out).keys()].sort(), ['a', 'b']);
});

test('passStoreRows: one row per store, seed both ways; a folder comes first and names its index', () => {
  assert.deepEqual(passStoreRows('tweak-files.jsonl'), [{ path: 'tweak-files.jsonl', rule: 'newer', seed: { download: true, upload: true } }]);
  assert.deepEqual(passStoreRows('app-icons.json', { folder: true }), [
    { path: 'app-icons/', rule: 'follows', index: 'app-icons.json', seed: { download: true, upload: true } },
    { path: 'app-icons.json', rule: 'newer', seed: { download: true, upload: true } },
  ]);
});

test('every pass in the pipeline has its store in the state-file list', () => {
  for (const pass of PASSES) assert.ok(STATE_FILES.some((row) => row.path === pass.store && row.rule === 'newer'), pass.name);
});

test('follows: a file takes the side whose index record for it is newer; one side only is kept', () => {
  const [backend, local] = [temp(), temp()];
  const index = (...records) => json(...records.map(([key, checkedAt]) => ok(key, checkedAt, { file: `${key}.png` })));
  write(join(backend, 'app-icons.json'), index(['one', '2026-12-25'], ['two', '2026-12-01']));
  write(join(local, 'app-icons.json'), index(['one', '2026-12-20'], ['two', '2026-12-26']));
  for (const name of ['one', 'two', 'backend-only']) write(join(backend, 'app-icons', `${name}.png`), `backend ${name}`);
  for (const name of ['one', 'two', 'local-only']) write(join(local, 'app-icons', `${name}.png`), `local ${name}`);
  const out = temp();
  // The paths as the seed commands give them: the index is found beside the folder.
  const merged = (name) => {
    const target = join(out, name);
    MERGE_RULES.follows({ ours: join(backend, 'app-icons', name), theirs: join(local, 'app-icons', name), out: target });
    return existsSync(target) ? readFileSync(target, 'utf8') : null;
  };
  assert.equal(merged('one.png'), 'backend one');
  assert.equal(merged('two.png'), 'local two');
  assert.equal(merged('backend-only.png'), 'backend backend-only');
  assert.equal(merged('local-only.png'), 'local local-only');
});

test('a rejected push merges a pass store and its folder', () => {
  const root = temp();
  const remote = join(root, 'remote.git');
  const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', remote]);
  const env = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com' };
  const stateFiles = passStoreRows('app-icons.json', { folder: true });
  const clone = (name) => {
    const dir = join(root, name);
    pullState({ remoteURL: remote, dir, env });
    git(dir, 'config', 'user.name', 't');
    git(dir, 'config', 'user.email', 't@example.com');
    return dir;
  };
  const writeIcon = (dir, key, checkedAt, extra = []) => {
    write(join(dir, 'app-icons.json'), json(ok(key, checkedAt, { file: `${key}.png` }), ...extra));
    write(join(dir, 'app-icons', `${key}.png`), `${checkedAt} ${key}`);
  };

  const first = clone('first');
  const second = clone('second');
  writeIcon(first, 'app', '2026-12-26');
  pushState({ dir: first, message: 'first', env, stateFiles });
  writeIcon(second, 'app', '2026-12-20', [ok('mine', '2026-12-20')]);
  pushState({ dir: second, message: 'second', env, stateFiles });

  const merged = clone('third');
  assert.equal(readFileSync(join(merged, 'app-icons', 'app.png'), 'utf8'), '2026-12-26 app', 'the newer read of the icon wins');
  assert.deepEqual([...readPassStore(join(merged, 'app-icons.json')).keys()].sort(), ['app', 'mine']);
});

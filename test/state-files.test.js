import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { STATE_FILES, MERGE_RULES, PinConflictError } from '../src/state-files.js';
import { readFactsFile } from '../src/facts-store.js';

/** Runs one merge rule on text versions (undefined = no file) and returns the result text, or null. */
function merge(rule, { base, ours, theirs }) {
  const dir = mkdtempSync(join(tmpdir(), 'state-files-'));
  const paths = {};
  for (const [side, text] of Object.entries({ base, ours, theirs })) {
    paths[side] = join(dir, side);
    if (text !== undefined) writeFileSync(paths[side], text);
  }
  const out = join(dir, 'out');
  MERGE_RULES[rule]({ ...paths, out });
  return existsSync(out) ? readFileSync(out, 'utf8') : null;
}

const lines = (...records) => records.map((r) => `${JSON.stringify(r)}\n`).join('');
const ok = (url, at, extra = {}) => ({ url, status: 'ok', checkedAt: at, ...extra });
const facts = (text) => {
  const path = join(mkdtempSync(join(tmpdir(), 'state-files-')), 'facts');
  writeFileSync(path, text);
  return readFactsFile(path);
};
const registry = (apps, libraries = []) => `${JSON.stringify({ version: 1, libraries, sources: { demo: apps } })}\n`;
const app = (keeper, variants) => ({ keeper, variants: Object.fromEntries(Object.entries(variants).map(([key, id]) => [key, { id, entries: [] }])) });

test('the list names every state file with its merge rule and what the seed moves', () => {
  assert.deepEqual(
    STATE_FILES.map(({ path, rule, seed }) => [path, rule, seed.download, seed.upload]),
    [
      ['ipa-facts/', 'facts', true, true],
      ['ipa-facts.jsonl', 'retired', false, false],
      ['ipa-facts-archive/', 'facts', true, true],
      ['variants.json', 'registry', false, false],
      ['entry-archive/', 'entries', true, true],
      ['hosts.json', 'ours', false, false],
      ['avatars/', 'ours', false, false],
      ['bridges.json', 'theirs', true, false],
      ['upstreams.json', 'upstreams', false, false],
      ['tweak-files.jsonl', 'newer', true, true],
      ['settings-bundles.jsonl', 'newer', true, true],
      ['extension-types.json', 'newer', true, true],
      ['app-icons/', 'follows', true, true],
      ['app-icons.json', 'newer', true, true],
      ['app-store.jsonl', 'newer', true, true],
    ],
  );
});

test('every merge rule in the list is implemented', () => {
  for (const { path, rule } of STATE_FILES) assert.equal(typeof MERGE_RULES[rule], 'function', `${path}: no implementation for rule "${rule}"`);
});

test('ours keeps the writer\'s copy and theirs the remote\'s, a missing file included', () => {
  assert.equal(merge('ours', { ours: 'mine', theirs: 'remote' }), 'mine');
  assert.equal(merge('ours', { theirs: 'remote' }), null);
  assert.equal(merge('theirs', { ours: 'mine', theirs: 'remote' }), 'remote');
  assert.equal(merge('theirs', { ours: 'mine' }), null);
  assert.equal(merge('retired', { ours: 'mine', theirs: 'remote' }), 'remote', 'a retired file another writer changed is kept');
  assert.equal(merge('retired', { base: 'was', theirs: 'remote' }), 'remote');
});

test('facts: records are combined, with pickRecord for one both writers changed', () => {
  const result = facts(merge('facts', {
    ours: lines(ok('https://a/both.ipa', '2026-12-20'), ok('https://a/ours.ipa', '2026-12-20')),
    theirs: lines(ok('https://a/both.ipa', '2026-12-25'), ok('https://a/theirs.ipa', '2026-12-20')),
  }));
  assert.equal(result.size, 3);
  assert.equal(result.get('https://a/both.ipa').checkedAt, '2026-12-25');
});

test('facts: a record only one writer changed or pruned stays changed or pruned', () => {
  const marked = ok('https://a/marked.ipa', '2026-12-01');
  const pruned = ok('https://a/pruned.ipa', '2026-11-01', { missingSince: '2026-11-01' });
  const result = facts(merge('facts', {
    base: lines(marked, pruned),
    ours: lines(marked), // this writer pruned one and did not touch the other
    theirs: lines({ ...marked, missingSince: '2026-12-26' }, pruned),
  }));
  assert.deepEqual([...result.keys()], ['https://a/marked.ipa']);
  assert.equal(result.get('https://a/marked.ipa').missingSince, '2026-12-26');
});

test('entries: the Entry archive keeps the lines of both writers, newer lastSeen winning', () => {
  const line = (url, lastSeen, extra = {}) => ({ key: url, entry: { downloadURL: url, ...extra }, firstSeen: '2026-12-01', lastSeen, from: { aggregate: 0 } });
  const result = merge('entries', {
    base: lines(line('https://a/both.ipa', '2026-12-10')),
    ours: lines(line('https://a/both.ipa', '2026-12-20', { version: 'old' }), line('https://a/ours.ipa', '2026-12-20')),
    theirs: lines(line('https://a/both.ipa', '2026-12-25', { version: 'new' }), line('https://a/theirs.ipa', '2026-12-20')),
  });
  const merged = result.trim().split('\n').map((row) => JSON.parse(row));
  assert.deepEqual(merged.map((l) => l.key), ['https://a/both.ipa', 'https://a/ours.ipa', 'https://a/theirs.ipa']);
  assert.equal(merged[0].entry.version, 'new');
});

test('entries: on the same day the writer\'s Entry wins and the remote\'s sourceSlug stays', () => {
  const line = (version, sourceSlug) => ({ key: 'https://a/1.ipa', entry: { downloadURL: 'https://a/1.ipa', version }, firstSeen: '2026-12-01', lastSeen: '2026-12-20', from: { aggregate: 0 }, sourceSlug });
  const [merged] = merge('entries', { ours: lines(line('mine', 'mine')), theirs: lines(line('remote', 'published')) }).trim().split('\n').map((row) => JSON.parse(row));
  assert.equal(merged.entry.version, 'mine');
  assert.equal(merged.sourceSlug, 'published');
});

test('registry: new Variants and libraries of both writers are kept', () => {
  const result = JSON.parse(merge('registry', {
    base: registry({ 'com.a': app('x|ext', { 'x|ext': 'com.a' }) }, ['x']),
    ours: registry({ 'com.a': app('x|ext', { 'x|ext': 'com.a', 'y|ext': 'com.a.y' }) }, ['x', 'y']),
    theirs: registry({ 'com.a': app('x|ext', { 'x|ext': 'com.a', 'z|ext': 'com.a.z' }), 'com.b': app('none|ext', { 'none|ext': 'com.b' }) }, ['x', 'z']),
  }));
  assert.deepEqual(Object.keys(result.sources.demo['com.a'].variants), ['x|ext', 'y|ext', 'z|ext']);
  assert.equal(result.sources.demo['com.a'].keeper, 'x|ext');
  assert.equal(result.sources.demo['com.b'].variants['none|ext'].id, 'com.b');
  assert.deepEqual(result.libraries, ['x', 'y', 'z']);
});

test('registry: a Variant this writer carried over to a new Fingerprint does not come back under the old one', () => {
  const base = registry({ 'com.a': app('old|ext', { 'old|ext': 'com.a' }) });
  const result = JSON.parse(merge('registry', {
    base,
    ours: registry({ 'com.a': app('new|ext', { 'new|ext': 'com.a' }) }),
    theirs: registry({ 'com.a': app('old|ext', { 'old|ext': 'com.a' }), 'com.b': app('none|ext', { 'none|ext': 'com.b' }) }),
  }));
  assert.deepEqual(Object.keys(result.sources.demo['com.a'].variants), ['new|ext']);
  assert.equal(result.sources.demo['com.a'].keeper, 'new|ext');
});

test('registry: a change to a pin this writer used is a conflict', () => {
  const cases = {
    'one Variant, two IDs': {
      ours: registry({ 'com.a': app('x|ext', { 'x|ext': 'com.a', 'y|ext': 'com.a.mine' }) }),
      theirs: registry({ 'com.a': app('x|ext', { 'x|ext': 'com.a', 'y|ext': 'com.a.remote' }) }),
    },
    'two real-ID keepers': {
      ours: registry({ 'com.a': app('x|ext', { 'x|ext': 'com.a' }) }),
      theirs: registry({ 'com.a': app('y|ext', { 'y|ext': 'com.a' }) }),
    },
    'one new ID for two new Variants': {
      ours: registry({ 'com.a': app(null, { 'x|ext': 'com.a.tweak' }) }),
      theirs: registry({ 'com.a': app(null, { 'y|ext': 'com.a.Tweak' }) }),
    },
    'a pin changed on the remote while this writer kept it': {
      base: registry({ 'com.a': app('x|ext', { 'x|ext': 'com.a', 'y|ext': 'com.a.y' }) }),
      ours: registry({ 'com.a': app('x|ext', { 'x|ext': 'com.a', 'y|ext': 'com.a.y' }) }),
      theirs: registry({ 'com.a': app('x|ext', { 'x|ext': 'com.a', 'y|ext': 'com.a.edited' }) }),
    },
  };
  for (const [name, versions] of Object.entries(cases)) {
    assert.throws(() => merge('registry', versions), PinConflictError, name);
  }
});

test('registry: a broken file is reported without any of its contents', () => {
  assert.throws(
    () => merge('registry', { ours: registry({}), theirs: 'sekret-record' }),
    (error) => /variants\.json/.test(error.message) && !error.message.includes('sekret'),
  );
});

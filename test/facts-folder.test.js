// The facts store on disk: a folder of 16 files chosen by the Facts key, and the move from the old single file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { factsKey, openFactsStore, readFacts } from '../src/facts-store.js';
import { storeLines } from './helpers/facts.js';

const NAMES = [...'0123456789abcdef'].map((digit) => `${digit}.jsonl`);
const temp = () => mkdtempSync(join(tmpdir(), 'facts-folder-'));
const url = (n) => `https://github.com/o/r/releases/download/v${n}/App${n}.ipa`;
const tg = (token, file) => `https://fastsign.dev/d/${token}/ipavault/${file}`;
const record = (n, extra = {}) => ({ url: url(n), status: 'ok', checkedAt: '2026-12-20T00:00:00.000Z', bundleID: `com.example.app${n}`, size: n, extensions: ['Widget'], libraries: ['Tweak.dylib'], ...extra });
const records = (count) => Array.from({ length: count }, (_, i) => record(i));
const jsonl = (list) => list.map((r) => `${JSON.stringify(r)}\n`).join('');
const sorted = (map) => [...map.values()].sort((a, b) => a.url.localeCompare(b.url));
const nameFor = (address) => `${createHash('sha1').update(factsKey(address)).digest('hex')[0]}.jsonl`;

/** A store holding `list`, compacted. */
function storeWith(list) {
  const dir = join(temp(), 'ipa-facts');
  const store = openFactsStore(dir);
  for (const r of list) store.append(r);
  store.compact();
  return { dir, store };
}

/** Gives every file an old time, so that a rewrite shows, and returns their contents. */
function age(dir) {
  const old = new Date('2020-01-01T00:00:00Z');
  return new Map(NAMES.map((name) => {
    utimesSync(join(dir, name), old, old);
    return [name, readFileSync(join(dir, name), 'utf8')];
  }));
}
const rewritten = (dir) => NAMES.filter((name) => statSync(join(dir, name)).mtimeMs > Date.parse('2021-01-01'));

test('1,000 records spread over all 16 files by the hash of their Facts key, and a reload gives the same records', () => {
  const list = records(1000);
  const { dir, store } = storeWith(list);
  assert.deepEqual(readdirSync(dir).sort(), NAMES);
  for (const name of NAMES) {
    const lines = readFileSync(join(dir, name), 'utf8').split('\n').filter(Boolean);
    assert.ok(lines.length > 20, `${name} holds ${lines.length}`);
    const urls = lines.map((line) => JSON.parse(line).url);
    assert.deepEqual(urls, [...urls].sort(), `${name} is sorted`);
    for (const address of urls) assert.equal(nameFor(address), name);
  }
  assert.deepEqual(sorted(openFactsStore(dir).facts), sorted(store.facts));
  assert.deepEqual(sorted(readFacts(dir)), sorted(store.facts));
  assert.equal(storeLines(dir).length, 1000);
});

test('the same file under a new fastsign token stays in the same file', () => {
  const { dir, store } = storeWith([{ url: tg('one', 'a.ipa'), status: 'ok' }]);
  store.append({ url: tg('two', 'a.ipa'), status: 'ok', size: 2 });
  store.compact();
  assert.deepEqual(storeLines(dir), [JSON.stringify({ url: tg('two', 'a.ipa'), status: 'ok', size: 2 })]);
});

test('an appended record is on disk at once, in its own file', () => {
  const dir = join(temp(), 'ipa-facts');
  openFactsStore(dir).append(record(1));
  assert.equal(readFileSync(join(dir, nameFor(url(1))), 'utf8'), jsonl([record(1)]));
});

test('a half-written last line in one file is skipped, and the next record starts a new line', () => {
  const { dir } = storeWith(records(40));
  const name = nameFor(url(1000));
  appendFileSync(join(dir, name), '{"url":"broken half-writ');
  const store = openFactsStore(dir);
  assert.equal(store.facts.size, 40);
  store.append(record(1000));
  assert.equal(readFacts(dir).size, 41);
});

test('compacting rewrites only the files whose records changed', () => {
  const { dir, store } = storeWith(records(200));
  let before = age(dir);
  store.compact();
  assert.deepEqual(rewritten(dir), [], 'nothing changed, nothing rewritten');

  // A change made in memory, as markAndPrune makes them.
  store.facts.set(url(7), record(7, { missingSince: '2026-12-21T00:00:00.000Z' }));
  store.compact();
  assert.deepEqual(rewritten(dir), [nameFor(url(7))]);
  for (const name of NAMES.filter((n) => n !== nameFor(url(7)))) assert.equal(readFileSync(join(dir, name), 'utf8'), before.get(name));

  before = age(dir);
  store.facts.delete(url(8));
  store.compact();
  assert.deepEqual(rewritten(dir), [nameFor(url(8))]);
  assert.equal(readFacts(dir).has(url(8)), false);
  assert.deepEqual(readdirSync(join(dir, '..')), ['ipa-facts'], 'no temporary file is left');
});

test('migration: the old single file becomes the folder with every record identical, and is removed', () => {
  const state = temp();
  const dir = join(state, 'ipa-facts');
  const list = records(300);
  writeFileSync(join(state, 'ipa-facts.jsonl'), jsonl(list));
  assert.deepEqual(sorted(readFacts(dir)), [...list].sort((a, b) => a.url.localeCompare(b.url)), 'reading alone changes nothing');
  assert.deepEqual(readdirSync(state), ['ipa-facts.jsonl']);

  const messages = [];
  const store = openFactsStore(dir, { log: (m) => messages.push(m) });
  assert.equal(store.facts.size, 300);
  assert.deepEqual(readdirSync(state), ['ipa-facts'], 'the old file is gone');
  assert.deepEqual(readdirSync(dir).sort(), NAMES);
  assert.deepEqual(storeLines(dir).sort(), list.map((r) => JSON.stringify(r)).sort(), 'line for line, key order included');
  assert.doesNotMatch(messages.join('\n'), /Left over/);
});

test('migration combines records that share a Facts key, as reading the old file did', () => {
  const state = temp();
  writeFileSync(join(state, 'ipa-facts.jsonl'), jsonl([
    { url: tg('t1', 'a.ipa'), status: 'ok', checkedAt: '2026-12-21', size: 1 },
    { url: tg('t2', 'a.ipa'), status: 'failed', lastTriedAt: '2026-12-22' },
  ]));
  openFactsStore(join(state, 'ipa-facts'));
  assert.deepEqual(storeLines(join(state, 'ipa-facts')), [JSON.stringify({ url: tg('t1', 'a.ipa'), status: 'ok', checkedAt: '2026-12-21', size: 1 })]);
});

test('migration stopped half way (the folder not yet in place) starts again from the old file', () => {
  const state = temp();
  mkdirSync(join(state, 'ipa-facts.new'));
  writeFileSync(join(state, 'ipa-facts.new', '0.jsonl'), jsonl([record(99)]));
  writeFileSync(join(state, 'ipa-facts.jsonl'), jsonl(records(5)));
  const store = openFactsStore(join(state, 'ipa-facts'));
  assert.equal(store.facts.size, 5);
  assert.equal(store.facts.has(url(99)), false);
  assert.deepEqual(readdirSync(state), ['ipa-facts']);
});

test('a folder and an old file: the folder is used, and the old file is reported and left alone', () => {
  const { dir } = storeWith(records(5));
  const legacy = `${dir}.jsonl`;
  writeFileSync(legacy, jsonl([record(50)]));
  const messages = [];
  const store = openFactsStore(dir, { log: (m) => messages.push(m) });
  store.compact();
  assert.equal(store.facts.size, 5);
  assert.equal(store.facts.has(url(50)), false);
  assert.equal(readFacts(dir).size, 5);
  assert.equal(readFileSync(legacy, 'utf8'), jsonl([record(50)]));
  assert.equal(messages.length, 1);
  assert.match(messages[0], /Left over: .*ipa-facts\.jsonl/);
});

test('readFacts also reads a single file by its own path, and gives nothing where there is no store', () => {
  const state = temp();
  writeFileSync(join(state, 'copy.jsonl'), jsonl(records(3)));
  assert.equal(readFacts(join(state, 'copy.jsonl')).size, 3);
  assert.equal(readFacts(join(state, 'ipa-facts')).size, 0);
  assert.equal(existsSync(join(state, 'ipa-facts')), false);
});

// The Entry archive: one line for every Entry ever seen, by Facts key (docs/design.md "Code and tests"). Not the facts
// archive (`ipa-facts-archive/`, test/slow/facts-archive.test.js), which keeps IPA facts records.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, statSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { openArchive, mergeArchives, ENTRY_ARCHIVE_DIR } from '../src/entry-archive.js';
import { ARCHIVE_DIR } from '../src/facts-store.js';

const temp = () => join(mkdtempSync(join(tmpdir(), 'entry-archive-')), ENTRY_ARCHIVE_DIR);
const gh = (n) => `https://github.com/o/r/releases/download/v${n}/App${n}.ipa`;
const tg = (token, file = 'a.ipa') => `https://fastsign.dev/d/${token}/ipavault/${file}`;
const entry = (url, extra = {}) => ({ name: 'App', bundleIdentifier: 'com.example.app', downloadURL: url, ...extra });
const seen = (date, position = 0, extra = {}) => ({ input: 'aggregate', position, date, ...extra });

const NAMES = [...'0123456789abcdef'].map((digit) => `${digit}.jsonl`);
const nameFor = (key) => `${createHash('sha1').update(key).digest('hex')[0]}.jsonl`;
const filesIn = (dir) => NAMES.filter((name) => existsSync(join(dir, name)));
const rows = (dir) => filesIn(dir).flatMap((name) => readFileSync(join(dir, name), 'utf8').split('\n').filter(Boolean));
/** The lines on disk, after the archive is read again. */
const reread = (dir) => openArchive(dir).lines;

test('the Entry archive has a folder of its own, not the facts archive\'s', () => {
  assert.equal(ENTRY_ARCHIVE_DIR, 'entry-archive');
  assert.notEqual(ENTRY_ARCHIVE_DIR, ARCHIVE_DIR);
});

test('a new download URL gets a line, on disk at once', () => {
  const dir = temp();
  const archive = openArchive(dir);
  const raw = entry(gh(1), { localizedDescription: 'as collected', versions: [{ version: '1.0', downloadURL: gh(1) }] });
  archive.add(raw, seen('2026-12-20', 7));
  const line = { key: gh(1), entry: raw, firstSeen: '2026-12-20', lastSeen: '2026-12-20', from: { aggregate: 7 } };
  assert.deepEqual(archive.lines.get(gh(1)), line);
  assert.deepEqual(rows(dir), [JSON.stringify(line)], 'the raw Entry, not a cleaned copy');
  assert.deepEqual(filesIn(dir), [nameFor(gh(1))]);
});

test('the same URL again stays one line, with lastSeen moved', () => {
  const dir = temp();
  const archive = openArchive(dir);
  archive.add(entry(gh(1)), seen('2026-12-20', 7));
  archive.add(entry(gh(1)), seen('2026-12-22', 9));
  for (const lines of [archive.lines, reread(dir)]) {
    assert.equal(lines.size, 1);
    assert.equal(lines.get(gh(1)).firstSeen, '2026-12-20');
    assert.equal(lines.get(gh(1)).lastSeen, '2026-12-22');
    assert.deepEqual(lines.get(gh(1)).from, { aggregate: 9 });
  }
});

test('a date may be a time or a timestamp; only the day is kept', () => {
  const archive = openArchive(temp());
  archive.add(entry(gh(1)), seen(Date.parse('2026-12-20T03:00:00Z'), 1));
  archive.add(entry(gh(1)), seen('2026-12-20T23:59:00.000Z', 2, { input: 'feed:demo' }));
  assert.equal(archive.lines.get(gh(1)).lastSeen, '2026-12-20');
  assert.deepEqual(archive.lines.get(gh(1)).from, { aggregate: 1, 'feed:demo': 2 });
});

test('the same file under two fastsign tokens is one line with the newest URL', () => {
  const dir = temp();
  const archive = openArchive(dir);
  archive.add(entry(tg('one')), seen('2026-12-20'));
  archive.add(entry(tg('two')), seen('2026-12-21'));
  for (const lines of [archive.lines, reread(dir)]) {
    assert.deepEqual([...lines.keys()], [tg('*')]);
    assert.equal(lines.get(tg('*')).entry.downloadURL, tg('two'));
    assert.equal(lines.get(tg('*')).firstSeen, '2026-12-20');
  }
});

test('a file replaced at the same URL is one line, the newest Entry', () => {
  const dir = temp();
  const archive = openArchive(dir);
  archive.add(entry(gh(1), { version: '1.0', size: 10 }), seen('2026-12-20'));
  archive.add(entry(gh(1), { version: '2.0', size: 20 }), seen('2026-12-21'));
  assert.equal(reread(dir).size, 1);
  assert.deepEqual(reread(dir).get(gh(1)).entry, entry(gh(1), { version: '2.0', size: 20 }));
});

test('two inputs on one day are both in from, with their positions; a later day starts from again', () => {
  const dir = temp();
  const archive = openArchive(dir);
  archive.add(entry(gh(1)), seen('2026-12-20', 1234));
  archive.add(entry(gh(1)), seen('2026-12-20', 3, { input: 'feed:demo' }));
  assert.deepEqual(reread(dir).get(gh(1)).from, { aggregate: 1234, 'feed:demo': 3 });
  archive.add(entry(gh(1)), seen('2026-12-21', 4, { input: 'feed:demo' }));
  assert.deepEqual(reread(dir).get(gh(1)).from, { 'feed:demo': 4 });
});

test('sourceSlug is set when an Entry is first archived and never changes', () => {
  const dir = temp();
  const archive = openArchive(dir);
  archive.add(entry(gh(1)), seen('2026-12-20', 0, { sourceSlug: 'first' }));
  archive.add(entry(gh(1)), seen('2026-12-21', 0, { sourceSlug: 'second' }));
  archive.add(entry(gh(1)), seen('2026-12-22'));
  assert.equal(archive.lines.get(gh(1)).sourceSlug, 'first');
  assert.equal(reread(dir).get(gh(1)).sourceSlug, 'first');
  // First seen without one: a feed that lists it later does not get it, not even on the same day.
  archive.add(entry(gh(2)), seen('2026-12-20'));
  archive.add(entry(gh(2)), seen('2026-12-20', 0, { sourceSlug: 'late' }));
  archive.recordListing([entry(gh(2))], { date: '2026-12-23', listings: new Map([[gh(2), { from: { 'feed:late': 0 }, sourceSlug: 'late' }]]) });
  assert.equal('sourceSlug' in archive.lines.get(gh(2)), false);
  assert.equal('sourceSlug' in reread(dir).get(gh(2)), false);
});

test('recordListing takes the inputs and sourceSlug of each new line from the merge', () => {
  const archive = openArchive(temp());
  const listings = new Map([[gh(1), { from: { aggregate: 4, 'feed:demo': 0 }, sourceSlug: 'demo' }]]);
  archive.recordListing([entry(gh(1))], { date: '2026-12-20', listings });
  assert.deepEqual(archive.lines.get(gh(1)).from, { aggregate: 4, 'feed:demo': 0 });
  assert.equal(archive.lines.get(gh(1)).sourceSlug, 'demo');
});

test('an Entry\'s URL may be only in its first version', () => {
  const archive = openArchive(temp());
  archive.add({ name: 'App', versions: [{ downloadURL: tg('one') }] }, seen('2026-12-20'));
  assert.deepEqual([...archive.lines.keys()], [tg('*')]);
});

test('an Entry without a download URL has no Facts key and is not archived', () => {
  const dir = temp();
  const archive = openArchive(dir);
  for (const bad of [{ name: 'App' }, entry(''), entry(42), entry(null)]) assert.equal(archive.add(bad, seen('2026-12-20')), false);
  assert.equal(archive.add(entry(gh(1)), seen('2026-12-20')), true);
  assert.deepEqual([...archive.lines.keys()], [gh(1)]);
  assert.equal(rows(dir).length, 1);
});

test('compact writes one line per key, sorted by key, in 16 files chosen as the facts store\'s are', () => {
  const dir = temp();
  const archive = openArchive(dir);
  const urls = Array.from({ length: 500 }, (_, i) => gh((i * 263) % 500)); // in no order
  for (const url of urls) archive.add(entry(url), seen('2026-12-20'));
  for (const url of urls) archive.add(entry(url), seen('2026-12-21'));
  assert.equal(rows(dir).length, 1000, 'add only appends');
  archive.compact();
  assert.deepEqual(readdirSync(dir).sort(), NAMES);
  assert.equal(rows(dir).length, 500);
  for (const name of NAMES) {
    const keys = readFileSync(join(dir, name), 'utf8').split('\n').filter(Boolean).map((row) => JSON.parse(row).key);
    assert.ok(keys.length > 10, `${name} holds ${keys.length}`);
    assert.deepEqual(keys, [...keys].sort(), `${name} is sorted`);
    for (const key of keys) assert.equal(nameFor(key), name);
  }
  assert.deepEqual(reread(dir), archive.lines);
  assert.deepEqual(readdirSync(join(dir, '..')), [ENTRY_ARCHIVE_DIR], 'no temporary file is left');
});

test('compact rewrites only the files whose lines changed', () => {
  const dir = temp();
  const archive = openArchive(dir);
  for (let i = 0; i < 100; i += 1) archive.add(entry(gh(i)), seen('2026-12-20'));
  archive.compact();
  const old = new Date('2020-01-01T00:00:00Z');
  for (const name of filesIn(dir)) utimesSync(join(dir, name), old, old);
  archive.add(entry(gh(7)), seen('2026-12-21'));
  archive.compact();
  assert.deepEqual(filesIn(dir).filter((name) => statSync(join(dir, name)).mtimeMs > Date.parse('2021-01-01')), [nameFor(gh(7))]);
});

test('a damaged last line is ignored, and the next line starts on a fresh line', () => {
  const dir = temp();
  openArchive(dir).add(entry(gh(1)), seen('2026-12-20'));
  const name = nameFor(gh(1));
  // A second key in the same file, so that the appended line follows the damaged one.
  const other = Array.from({ length: 200 }, (_, i) => gh(i + 2)).find((url) => nameFor(url) === name);
  appendFileSync(join(dir, name), '{"key":"https://broken.example/half-writ');
  const archive = openArchive(dir);
  assert.deepEqual([...archive.lines.keys()], [gh(1)]);
  archive.add(entry(other), seen('2026-12-21'));
  assert.deepEqual([...reread(dir).keys()].sort(), [gh(1), other].sort());
});

test('a line that is not an archived Entry is ignored', () => {
  const dir = temp();
  openArchive(dir).add(entry(gh(1)), seen('2026-12-20'));
  const good = { key: gh(2), entry: entry(gh(2)), firstSeen: '2026-12-20', lastSeen: '2026-12-20', from: { aggregate: 0 } };
  const bad = [null, 'text', [], {}, { ...good, entry: null }, { ...good, entry: {} }, { ...good, lastSeen: 5 }, { ...good, firstSeen: undefined }, { ...good, from: null }];
  appendFileSync(join(dir, '0.jsonl'), bad.map((line) => `${JSON.stringify(line)}\n`).join(''));
  assert.deepEqual([...reread(dir).keys()], [gh(1)]);
});

/** The lines of an archive built from `[entry, seen]` pairs. */
function linesOf(...additions) {
  const archive = openArchive(temp());
  for (const [raw, when] of additions) archive.add(raw, when);
  return archive.lines;
}

test('merging two archives gives the union, the newer lastSeen winning per key', () => {
  const a = linesOf(
    [entry(gh(1), { version: 'a1' }), seen('2026-12-10', 1)],
    [entry(gh(1), { version: 'a1' }), seen('2026-12-22', 1)],
    [entry(gh(2)), seen('2026-12-20', 2)],
  );
  const b = linesOf(
    [entry(gh(1), { version: 'b1' }), seen('2026-12-15', 9, { input: 'feed:demo' })],
    [entry(gh(3)), seen('2026-12-21', 3)],
  );
  const expected = { key: gh(1), entry: entry(gh(1), { version: 'a1' }), firstSeen: '2026-12-10', lastSeen: '2026-12-22', from: { aggregate: 1 } };
  for (const merged of [mergeArchives(a, b), mergeArchives(b, a)]) {
    assert.deepEqual([...merged.keys()].sort(), [gh(1), gh(2), gh(3)]);
    assert.deepEqual(merged.get(gh(1)), expected);
    assert.deepEqual(merged.get(gh(2)), a.get(gh(2)));
    assert.deepEqual(merged.get(gh(3)), b.get(gh(3)));
  }
  assert.equal(a.size, 2, 'neither input is changed');
  assert.equal(b.size, 2);
});

test('merging takes firstSeen from the earlier line and sourceSlug with it', () => {
  const early = linesOf([entry(gh(1)), seen('2026-12-01', 0, { sourceSlug: 'early' })]);
  const late = linesOf([entry(gh(1)), seen('2026-12-20', 0, { sourceSlug: 'late' })]);
  for (const merged of [mergeArchives(early, late), mergeArchives(late, early)]) {
    assert.equal(merged.get(gh(1)).firstSeen, '2026-12-01');
    assert.equal(merged.get(gh(1)).lastSeen, '2026-12-20');
    assert.equal(merged.get(gh(1)).sourceSlug, 'early');
  }
  const unset = linesOf([entry(gh(1)), seen('2026-11-01')]);
  assert.equal('sourceSlug' in mergeArchives(unset, late).get(gh(1)), false, 'first seen without one, so it never gets one');
  assert.equal('sourceSlug' in mergeArchives(late, unset).get(gh(1)), false);
});

test('merging two lines of one day: both inputs, the second\'s Entry, and the first\'s sourceSlug', () => {
  const a = linesOf([entry(tg('one')), seen('2026-12-20', 1, { sourceSlug: 'kept' })]);
  const b = linesOf([entry(tg('two')), seen('2026-12-20', 5, { input: 'feed:demo', sourceSlug: 'other' })]);
  const merged = mergeArchives(a, b).get(tg('*'));
  assert.equal(merged.entry.downloadURL, tg('two'));
  assert.deepEqual(merged.from, { aggregate: 1, 'feed:demo': 5 });
  assert.equal(merged.sourceSlug, 'kept');
});

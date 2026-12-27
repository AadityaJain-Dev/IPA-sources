// The facts store: one JSON line per download URL with what its IPA contains (spec "State" and
// "Failure handling"), in a folder of 16 files. Append-only during a run so a crash loses at most one line;
// compacted at the end.
import { appendFileSync, mkdirSync, readFileSync, writeFileSync, existsSync, rmSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { replaceFile, renameRetrying } from './fs-safe.js';
import { dirname, join } from 'node:path';

export const STATUS = Object.freeze({ OK: 'ok', FAILED: 'failed', UNREADABLE: 'unreadable' });

/**
 * The **Facts version** of the records written now: which set of facts a read collects. It goes up when a read
 * starts collecting more, and `seed` then reads the `ok` records below it again. Version 2 (ipa-reread 10 and
 * 11) adds the main program and `iTunesMetadata.plist`.
 */
export const FACTS_VERSION = 2;

/** A record written before versions were stored is version 1. */
export const factsVersionOf = (record) => record.factsVersion ?? 1;

const DAY = 24 * 60 * 60 * 1000;

/**
 * The **Facts key** of a download URL: the URL with its volatile part removed, so the same file always finds the
 * same record. fastsign.dev proxies Telegram files as `fastsign.dev/d/<token>/<handle>/<file>`, and the token
 * changes about daily; the same file under a new token is the same IPA.
 */
export function factsKey(url) {
  return typeof url === 'string' ? url.replace(/^(https?:\/\/(?:www\.)?fastsign\.dev\/d\/)[^/]+\//i, '$1*/') : url;
}

/** A Map from download URL to record that finds records by Facts key. Each record keeps the latest real URL. */
export class FactsMap extends Map {
  get(url) {
    return super.get(factsKey(url));
  }
  has(url) {
    return super.has(factsKey(url));
  }
  set(url, record) {
    return super.set(factsKey(url), record);
  }
  delete(url) {
    return super.delete(factsKey(url));
  }
}

const attemptTime = (record) => Date.parse(record.checkedAt ?? record.lastTriedAt ?? '') || 0;

/**
 * Which of two records for one IPA to keep: an `ok` record wins; between two `ok` records the higher Facts version
 * wins; otherwise the more recent attempt (a tie goes to `incoming`).
 */
export function pickRecord(current, incoming) {
  if (current.status === STATUS.OK && incoming.status !== STATUS.OK) return current;
  if (incoming.status === STATUS.OK && current.status !== STATUS.OK) return incoming;
  if (current.status === STATUS.OK) {
    const newer = factsVersionOf(incoming) - factsVersionOf(current);
    if (newer !== 0) return newer > 0 ? incoming : current;
  }
  return attemptTime(incoming) >= attemptTime(current) ? incoming : current;
}

/** The store is a folder, so that no file nears GitHub's 100 MiB limit (roadmap decision 27). */
export const FACTS_DIR = 'ipa-facts';
/** The single file the store used to be. It is moved into the folder once. */
export const LEGACY_FACTS_FILE = `${FACTS_DIR}.jsonl`;
export const SHARD_FILES = Object.freeze([...'0123456789abcdef'].map((digit) => `${digit}.jsonl`));
/** Records no published Entry points to any more, kept instead of deleted: a second store folder of the same shape. */
export const ARCHIVE_DIR = `${FACTS_DIR}-archive`;

/** The SHA-1 of a URL's Facts key, in hex: it picks the record's file and, in a split seed, its part. */
export const factsHash = (url) => createHash('sha1').update(factsKey(url)).digest('hex');

/** The file a record belongs in: the first hex digit of its hash, so the files stay even. */
export const shardFileOf = (url) => `${factsHash(url)[0]}.jsonl`;

/** The old single file beside the store folder `dir`. */
export const legacyFileOf = (dir) => `${dir}.jsonl`;

/**
 * Adds every parseable line of `text` to `facts`; later lines win. Broken lines (an interrupted write) are skipped.
 * Records saved under different URLs with one Facts key (the same file under an old and a new token) are combined
 * with `pickRecord`.
 */
export function addFactsText(facts, text) {
  for (const line of text.split('\n')) {
    if (line.trim() === '') continue;
    let record;
    try {
      record = JSON.parse(line);
    } catch {
      continue;
    }
    if (record && typeof record.url === 'string' && Object.values(STATUS).includes(record.status)) {
      const current = facts.get(record.url);
      facts.set(record.url, current && current.url !== record.url ? pickRecord(current, record) : record);
    }
  }
  return facts;
}

/** The records of one file; none when there is no file. */
export function readFactsFile(path) {
  return addFactsText(new FactsMap(), existsSync(path) ? readFileSync(path, 'utf8') : '');
}

function readFactsFolder(dir) {
  const facts = new FactsMap();
  for (const name of SHARD_FILES) {
    const path = join(dir, name);
    if (existsSync(path)) addFactsText(facts, readFileSync(path, 'utf8'));
  }
  return facts;
}

/**
 * The records at `path`, changing nothing. `path` is a store folder, read from the old single file beside it while
 * there is no folder yet; the path of one file is read as that file.
 */
export function readFacts(path) {
  if (!existsSync(path)) return readFactsFile(legacyFileOf(path));
  return statSync(path).isDirectory() ? readFactsFolder(path) : readFactsFile(path);
}

/**
 * Keeps the facts store small (spec "Failure handling"). `publishedURLs` are the download URLs of every Entry the build
 * publishes, whatever input it came from. A record of another URL gets `missingSince`; one that is back loses it; one
 * missing for more than `pruneAfterDays` days moves to `archive`, a store opened on the archive folder. The archive is
 * on disk when this returns, so the caller rewrites the store only afterwards and no record is ever in neither.
 * Only records that change are touched, so a normal day rewrites few lines. Returns { marked, cleared, archived }.
 */
export function markAndPrune(facts, publishedURLs, { now, pruneAfterDays, archive }) {
  const live = new Set([...publishedURLs].map(factsKey));
  const today = new Date(now).toISOString();
  const counts = { marked: 0, cleared: 0, archived: 0 };
  for (const [key, record] of [...facts]) {
    if (live.has(key)) {
      if (record.missingSince) {
        const { missingSince, ...rest } = record;
        facts.set(record.url, rest);
        counts.cleared += 1;
      }
    } else if (!record.missingSince) {
      facts.set(record.url, { ...record, missingSince: today });
      counts.marked += 1;
    } else if (now - Date.parse(record.missingSince) > pruneAfterDays * DAY) {
      const archived = archive.facts.get(record.url);
      archive.append(archived ? pickRecord(archived, record) : record);
      facts.delete(record.url);
      counts.archived += 1;
    }
  }
  if (counts.archived > 0) archive.compact();
  return counts;
}

/**
 * Moves the archived records of published URLs back into the store, so an IPA that returns is not read again. Run it
 * before choosing what to read. Each record is on disk in the store before the archive gives it up. Returns how many.
 */
export function restoreArchived(store, archive, publishedURLs) {
  let restored = 0;
  for (const url of publishedURLs) {
    const archived = archive.facts.get(url);
    if (!archived) continue;
    // Both can hold one after a run stopped half way, or after two writers.
    const live = store.facts.get(url);
    const { missingSince, ...record } = live ? pickRecord(archived, live) : archived;
    store.append(record);
    archive.facts.delete(url);
    restored += 1;
  }
  if (restored > 0) archive.compact();
  return restored;
}

/**
 * Moves the old single file beside `dir` into the store folder. The folder is built under another name and renamed
 * into place before the old file is removed, so a run stopped at any point loses nothing. When both are there, the
 * folder is the store and the old file is reported as left over.
 */
export function migrateFacts(dir, { log = () => {} } = {}) {
  const legacy = legacyFileOf(dir);
  if (!existsSync(legacy)) return;
  if (existsSync(dir)) {
    log(`Left over: ${legacy} is not read, because the facts store is ${dir}. Delete it once nothing in it is needed.`);
    return;
  }
  const building = `${dir}.new`;
  rmSync(building, { recursive: true, force: true });
  writeFactsFolder(building, readFactsFile(legacy));
  renameRetrying(building, dir);
  rmSync(legacy);
  log(`Moved the facts store from ${legacy} into ${dir}.`);
}

/** A crash can leave a half-written last line without a newline; this starts the next line of each file on a fresh one. */
export function endLastLines(dir) {
  for (const name of SHARD_FILES) {
    const path = join(dir, name);
    if (!existsSync(path)) continue;
    const text = readFileSync(path, 'utf8');
    if (text.length > 0 && !text.endsWith('\n')) appendFileSync(path, '\n');
  }
}

/**
 * Opens the store folder `dir`, moving the old single file into it first: `facts` is the in-memory map, `append`
 * writes one record immediately, `compact` rewrites the files whose records changed.
 */
export function openFactsStore(dir, { log } = {}) {
  mkdirSync(dirname(dir), { recursive: true });
  migrateFacts(dir, { log });
  mkdirSync(dir, { recursive: true });
  endLastLines(dir);
  const facts = readFactsFolder(dir);
  return {
    path: dir,
    facts,
    append(record) {
      facts.set(record.url, record);
      appendFileSync(join(dir, shardFileOf(record.url)), `${JSON.stringify(record)}\n`);
    },
    compact() {
      writeFactsFolder(dir, facts);
    },
  };
}

/** One line per record, sorted by URL. */
function factsText(facts, keys = [...facts.keys()]) {
  return keys.sort().map((key) => `${JSON.stringify(facts.get(key))}\n`).join('');
}

/** Rewrites one file with the latest record per URL, sorted by URL, through a temporary file. */
export function compactFactsFile(path, facts = readFactsFile(path)) {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.tmp`;
  writeFileSync(temporary, factsText(facts));
  replaceFile(temporary, path);
}

/**
 * Writes `facts` as the store folder `dir`: every record in its file, sorted by URL. A file that already holds exactly
 * that is not touched, so one changed record rewrites one file.
 */
export function writeFactsFolder(dir, facts) {
  mkdirSync(dir, { recursive: true });
  const keys = new Map(SHARD_FILES.map((name) => [name, []]));
  for (const key of facts.keys()) keys.get(shardFileOf(key)).push(key);
  for (const [name, own] of keys) {
    const path = join(dir, name);
    const text = factsText(facts, own);
    if (existsSync(path) && readFileSync(path, 'utf8') === text) continue;
    // Outside the folder, so that one left by a crash is never committed as part of the store.
    const temporary = `${dir}.${name}.tmp`;
    writeFileSync(temporary, text);
    replaceFile(temporary, path);
  }
}

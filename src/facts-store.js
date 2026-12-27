// The facts store: one JSON line per download URL with what its IPA contains (spec "State" and
// "Failure handling"). Append-only during a run so a crash loses at most one line; compacted at the end.
import { appendFileSync, mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { replaceFile } from './fs-safe.js';
import { dirname } from 'node:path';

export const STATUS = Object.freeze({ OK: 'ok', FAILED: 'failed', UNREADABLE: 'unreadable' });

/**
 * The **Facts version** of the records written now: which set of facts a read collects. It goes up when a read
 * starts collecting more, and `seed` then reads the `ok` records below it again. It becomes 2 only when both the
 * main program and `iTunesMetadata.plist` are read.
 */
export const FACTS_VERSION = 1;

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

/**
 * Reads every parseable line; later lines win. Broken lines (an interrupted write) are skipped. Records saved under
 * different URLs with one Facts key (the same file under an old and a new token) are combined with `pickRecord`.
 */
export function readFactsFile(path) {
  const facts = new FactsMap();
  if (!existsSync(path)) return facts;
  for (const line of readFileSync(path, 'utf8').split('\n')) {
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

/**
 * Keeps the facts store from growing for ever (spec "State"). A record whose URL is not in `liveURLs` gets
 * `missingSince`; one that is back loses it; one missing for more than `pruneAfterDays` days is removed.
 * Only records that change are touched, so a normal day rewrites few lines. Returns { marked, cleared, pruned }.
 */
export function markAndPrune(facts, liveURLs, { now, pruneAfterDays }) {
  const live = new Set([...liveURLs].map(factsKey));
  const today = new Date(now).toISOString();
  const counts = { marked: 0, cleared: 0, pruned: 0 };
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
      facts.delete(record.url);
      counts.pruned += 1;
    }
  }
  return counts;
}

/** Opens a store: `facts` is the in-memory map, `append` writes one record immediately. */
export function openFactsStore(path) {
  mkdirSync(dirname(path), { recursive: true });
  const facts = readFactsFile(path);
  // A crash can leave a half-written last line without a newline; start the next record on a fresh line.
  if (existsSync(path)) {
    const text = readFileSync(path, 'utf8');
    if (text.length > 0 && !text.endsWith('\n')) appendFileSync(path, '\n');
  }
  return {
    path,
    facts,
    append(record) {
      facts.set(record.url, record);
      appendFileSync(path, `${JSON.stringify(record)}\n`);
    },
    compact() {
      compactFactsFile(path, facts);
    },
  };
}

/** Rewrites the file with the latest record per URL, sorted by URL, through a temporary file. */
export function compactFactsFile(path, facts = readFactsFile(path)) {
  const urls = [...facts.keys()].sort();
  const text = urls.map((url) => JSON.stringify(facts.get(url))).join('\n');
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.tmp`;
  writeFileSync(temporary, text === '' ? '' : `${text}\n`);
  replaceFile(temporary, path);
}

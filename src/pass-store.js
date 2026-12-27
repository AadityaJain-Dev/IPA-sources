// A pass's store (spec "IPA inspection", *Passes*): one record per key, `{ key, status, checkedAt, … }`, in a file of
// sorted lines (`.jsonl`) or one JSON object keyed by key (`.json`). Append-only during a run so a crash loses at most
// one record; compacted at the end. A `.json` file cannot be appended to, so its new records go to `<file>.journal`
// first.
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { replaceFile } from './fs-safe.js';

const read = (path) => (existsSync(path) ? readFileSync(path, 'utf8') : '');
const journalOf = (path) => `${path}.journal`;

/** Both formats are written here, so the first line tells them apart: a `.json` store starts with `{` alone. */
export const isJSONStore = (text) => /^\{(\r?\n|\}\s*$)/.test(text);

const isRecord = (record) => typeof record?.key === 'string' && typeof record.status === 'string';
const attemptTime = (record) => Date.parse(record.checkedAt ?? '') || 0;

/**
 * Which of two records for one key to keep: an `ok` record wins over a failure, otherwise the newer `checkedAt`
 * (a tie goes to `incoming`).
 */
export function pickPassRecord(current, incoming) {
  if ((current.status === 'ok') !== (incoming.status === 'ok')) return current.status === 'ok' ? current : incoming;
  return attemptTime(incoming) >= attemptTime(current) ? incoming : current;
}

/** Adds the records of `text`, in either format, to `records`; later lines win. Broken lines are skipped. */
function addText(records, text) {
  if (isJSONStore(text)) {
    for (const [key, value] of Object.entries(JSON.parse(text))) {
      const record = { key, ...value };
      if (isRecord(record)) records.set(key, record);
    }
    return records;
  }
  for (const line of text.split('\n')) {
    if (line.trim() === '') continue;
    let record;
    try {
      record = JSON.parse(line);
    } catch {
      continue;
    }
    if (isRecord(record)) records.set(record.key, record);
  }
  return records;
}

/** The records at `path` (key → record), changing nothing; none when there is no file. */
export function readPassStore(path) {
  const records = addText(new Map(), read(path));
  for (const record of addText(new Map(), read(journalOf(path))).values()) {
    const current = records.get(record.key);
    records.set(record.key, current ? pickPassRecord(current, record) : record);
  }
  return records;
}

/** Writes `records` as the store `path`, sorted by key, unless it already holds exactly that. */
export function writePassStore(path, records, { json = path.endsWith('.json') } = {}) {
  const sorted = [...records.keys()].sort().map((key) => records.get(key));
  const text = json
    ? `${JSON.stringify(Object.fromEntries(sorted.map(({ key, ...rest }) => [key, rest])), null, 1)}\n`
    : sorted.map((record) => `${JSON.stringify(record)}\n`).join('');
  mkdirSync(dirname(path), { recursive: true });
  if (!existsSync(path) || read(path) !== text) {
    const temporary = `${path}.tmp`;
    writeFileSync(temporary, text);
    replaceFile(temporary, path);
  }
  rmSync(journalOf(path), { force: true });
}

/**
 * Opens the store `path`: `records` is the in-memory map, `append` writes one record at once, `compact` rewrites the
 * file. What a crashed run left is folded in.
 */
export function openPassStore(path) {
  if (!path.endsWith('.json') && !path.endsWith('.jsonl')) throw new Error(`A pass store is a .json or .jsonl file, not ${path}.`);
  const json = path.endsWith('.json');
  mkdirSync(dirname(path), { recursive: true });
  const records = readPassStore(path);
  // A `.json` store exists as soon as it is opened, so that a journal is never a store's only file.
  if (json && (existsSync(journalOf(path)) || !existsSync(path))) writePassStore(path, records);
  const appendTo = json ? journalOf(path) : path;
  // A crash can leave a half-written last line without a newline; start the next record on a fresh line.
  if (!json && existsSync(path) && read(path) !== '' && !read(path).endsWith('\n')) appendFileSync(path, '\n');
  return {
    path,
    records,
    append(record) {
      records.set(record.key, record);
      appendFileSync(appendTo, `${JSON.stringify(record)}\n`);
    },
    compact() {
      writePassStore(path, records);
    },
  };
}

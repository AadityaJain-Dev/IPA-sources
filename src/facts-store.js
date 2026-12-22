// The facts store: one JSON line per download URL with what its IPA contains (spec "State" and
// "Failure handling"). Append-only during a run so a crash loses at most one line; compacted at the end.
import { appendFileSync, mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { replaceFile } from './fs-safe.js';
import { dirname } from 'node:path';

export const STATUS = Object.freeze({ OK: 'ok', FAILED: 'failed', UNREADABLE: 'unreadable' });

/** Reads every parseable line; later lines win. Broken lines (an interrupted write) are skipped. */
export function readFactsFile(path) {
  const facts = new Map();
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
      facts.set(record.url, record);
    }
  }
  return facts;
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

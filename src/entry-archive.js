// The Entry archive: every Entry ever collected, one JSON line per Facts key, so a build can stay published after its
// Entry disappears upstream (docs/design.md "Code and tests"). Not the facts archive (`ipa-facts-archive/`, facts-store.js),
// which keeps what was read from IPAs. A folder of 16 files like the facts store: append-only during a run, so a
// crash loses at most one line, and compacted at the end. Nothing is ever removed.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { factsKey, shardFileOf, endLastLines, writeFactsFolder as writeShards, compactFactsFile as writeLinesFile, SHARD_FILES } from './facts-store.js';

export const ENTRY_ARCHIVE_DIR = 'entry-archive';

const urlOf = (entry) => entry?.downloadURL ?? entry?.versions?.[0]?.downloadURL;
const hasURL = (entry) => typeof urlOf(entry) === 'string' && urlOf(entry) !== '';
const isObject = (value) => typeof value === 'object' && value !== null;
const isLine = (line) =>
  isObject(line) && hasURL(line.entry) && typeof line.firstSeen === 'string' && typeof line.lastSeen === 'string' && isObject(line.from);

/**
 * The one line for two lines of a Facts key. The newer `lastSeen` wins, with its `entry` and `from`; on the same day
 * `b`'s `entry` wins and `from` holds the inputs of both. `firstSeen` is the earlier one, and `sourceSlug` is that of
 * the line first seen earlier, none if it has none; first seen on the same day, `a`'s, else `b`'s.
 */
function combine(a, b) {
  const [older, newer] = b.lastSeen >= a.lastSeen ? [a, b] : [b, a];
  const [first, second] = b.firstSeen < a.firstSeen ? [b, a] : [a, b];
  const sourceSlug = first.firstSeen === second.firstSeen ? first.sourceSlug ?? second.sourceSlug : first.sourceSlug;
  return {
    key: newer.key,
    entry: newer.entry,
    firstSeen: first.firstSeen,
    lastSeen: newer.lastSeen,
    from: older.lastSeen === newer.lastSeen ? { ...older.from, ...newer.from } : newer.from,
    ...(sourceSlug !== undefined && { sourceSlug }),
  };
}

function addLine(lines, line) {
  const current = lines.get(line.key);
  lines.set(line.key, current ? combine(current, line) : line);
}

/** Adds every line of `text` to `lines`. Broken lines (an interrupted write) are skipped. */
function addArchiveText(lines, text) {
  for (const row of text.split('\n')) {
    let line;
    try {
      line = JSON.parse(row);
    } catch {
      continue;
    }
    if (isLine(line)) addLine(lines, { ...line, key: factsKey(urlOf(line.entry)) });
  }
  return lines;
}

/** The lines of one file of the archive; none when there is no file. */
export function readArchiveFile(path) {
  return addArchiveText(new Map(), existsSync(path) ? readFileSync(path, 'utf8') : '');
}

/** Writes `lines` as one file of the archive, sorted by Facts key. */
export const writeArchiveFile = writeLinesFile;

/** The union of two archives' lines, combined per Facts key. Changes neither. */
export function mergeArchives(a, b) {
  const merged = new Map(a);
  for (const line of b.values()) addLine(merged, line);
  return merged;
}

/** The lines of the archive folder `path`, by Facts key; writes nothing, and none when there is no folder. */
export function readArchive(path) {
  const lines = new Map();
  for (const name of SHARD_FILES) {
    const file = join(path, name);
    if (existsSync(file)) addArchiveText(lines, readFileSync(file, 'utf8'));
  }
  return lines;
}

/** The Entries of the lines in `lines` whose Facts key none of `entries` has, in Facts key order. */
export function unlistedEntries(lines, entries) {
  const listed = new Set(entries.filter(hasURL).map((entry) => factsKey(urlOf(entry))));
  return [...lines.keys()].filter((key) => !listed.has(key)).sort().map((key) => lines.get(key).entry);
}

/**
 * Opens the archive folder `path`: `lines` is a Map by Facts key, `add` records that an input listed an Entry on a
 * day and appends the line immediately, `compact` rewrites the files whose lines changed, sorted by Facts key.
 */
export function openArchive(path) {
  mkdirSync(path, { recursive: true });
  endLastLines(path);
  const lines = readArchive(path);
  /** Puts one listing of an Entry into `lines`; returns its Facts key. */
  const note = (entry, { input, position, date, sourceSlug, from = { [input]: position } }, unread = []) => {
    const key = factsKey(urlOf(entry));
    // An input that failed today says nothing about what it lists, so it stays in `from`.
    for (const name of unread) {
      const kept = lines.get(key)?.from[name];
      if (kept !== undefined) from = { [name]: kept, ...from };
    }
    const day = new Date(date).toISOString().slice(0, 10);
    // Set only when the line is new: an Entry never moves to a feed's Source later.
    addLine(lines, { key, entry, firstSeen: day, lastSeen: day, from, ...(sourceSlug !== undefined && !lines.has(key) && { sourceSlug }) });
    return key;
  };
  const compact = () => writeShards(path, lines);
  return {
    path,
    lines,
    /**
     * `entry` is the raw Entry as collected; `input` is what listed it ("aggregate", "feed:<slug>"), at `position` in
     * that input's list; `date` is anything `Date` reads, and only its day is kept. Returns false for an Entry without
     * a download URL, which has no Facts key.
     */
    add(entry, listing) {
      if (!hasURL(entry)) return false;
      const key = note(entry, listing);
      appendFileSync(join(path, shardFileOf(key)), `${JSON.stringify(lines.get(key))}\n`);
      return true;
    },
    /**
     * Records everything one input lists on `date`: the first Entry of each Facts key, at its position in `entries`, so
     * that of two Entries with one download URL the archive keeps the one that wins a tie today. Writes each file once,
     * compacted, and returns the Entries of the lines this listing does not hold, in Facts key order. For a list merged
     * from several inputs, `listings` (src/collect.js) gives each key's `from` and `sourceSlug` instead of `input`.
     * `unread` names the inputs that failed: a line that another input lists keeps them in its `from`.
     */
    recordListing(entries, { input, date, listings, unread }) {
      const listed = new Set();
      entries.forEach((entry, position) => {
        if (!hasURL(entry)) return;
        const key = factsKey(urlOf(entry));
        if (!listed.has(key)) listed.add(note(entry, { input, position, date, ...listings?.get(key) }, unread));
      });
      compact();
      return unlistedEntries(lines, entries);
    },
    compact,
  };
}

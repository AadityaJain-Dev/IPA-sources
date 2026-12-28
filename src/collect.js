// Collect, the first step of a run (spec "Pipeline"). A Collector is `{ id, collect(ctx) }`; `collect` returns one
// result per input it reads: `{ input, entries, meta?, notModified?, http?, text? }` or `{ input, error }`, where an
// Entry has the Aggregate Repo's shape. A feed Collector's `id` is its input, so that it gets that input's saved state
// as `ctx.state` (`http`, `lastGoodRead`, `identifier`) and a throw fails only that input. Each input's last good read is
// kept in `upstreams.json`.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { factsKey } from './facts-store.js';

export const UPSTREAMS_FILE = 'upstreams.json';

const AGGREGATE = 'aggregate';
const FEED = 'feed:';
const urlOf = (entry) => entry?.downloadURL ?? entry?.versions?.[0]?.downloadURL;

/** The Aggregate Repo first, then the feeds in slug order. */
const byInput = (a, b) => {
  const [x, y] = [a, b].map(({ input }) => (input === AGGREGATE ? '' : input));
  return x < y ? -1 : x > y ? 1 : 0;
};

/** A copy of `entry` that downloads from `url`. */
function withURL(entry, url) {
  return {
    ...entry,
    ...(entry.downloadURL !== undefined && { downloadURL: url }),
    ...(entry.versions?.[0]?.downloadURL !== undefined && { versions: [{ ...entry.versions[0], downloadURL: url }, ...entry.versions.slice(1)] }),
  };
}

/**
 * Merges the results, already in order, by Facts key: Entries that two inputs list are one. The copy of the first feed
 * wins over the Aggregate Repo's, and the URL is the Aggregate Repo's where it lists the file: URLs with one Facts key
 * differ only in a fastsign token, and the Aggregate Repo's is the newest. One input's own Entries stay as they are.
 */
function merge(results) {
  const found = new Map();
  for (const { input, entries = [] } of results) {
    entries.forEach((entry, position) => {
      const url = urlOf(entry);
      if (!url) return;
      const key = factsKey(url);
      if (!found.has(key)) found.set(key, { winner: input, from: {} });
      const row = found.get(key);
      row.from[input] ??= position;
      if (input === AGGREGATE) row.url ??= url;
      else if (input.startsWith(FEED) && !row.sourceSlug) Object.assign(row, { winner: input, sourceSlug: input.slice(FEED.length) });
    });
  }
  const entries = results.flatMap(({ input, entries: own = [] }) =>
    own.flatMap((entry) => {
      const url = urlOf(entry);
      if (!url) return [entry];
      const row = found.get(factsKey(url));
      if (row.winner !== input) return [];
      return [input !== AGGREGATE && row.url && row.url !== url ? withURL(entry, row.url) : entry];
    }),
  );
  const listings = new Map([...found].map(([key, { from, sourceSlug }]) => [key, { from, ...(sourceSlug && { sourceSlug }) }]));
  return { entries, listings };
}

/** The records of `upstreams.json`, by input; none when there is no file. */
export function readUpstreams(path) {
  if (!existsSync(path)) return {};
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    // The parser's own message quotes the file, so it is not passed on.
    throw new Error(`A copy of ${UPSTREAMS_FILE} cannot be read.`);
  }
}

const byKey = (records) => Object.fromEntries(Object.entries(records).sort(([a], [b]) => (a < b ? -1 : 1)));

/** Writes `records`, sorted by input. */
export function writeUpstreams(path, records) {
  writeFileSync(path, `${JSON.stringify(byKey(records), null, 2)}\n`);
}

/** Per input, the record with the newer `lastGoodRead`; `ours` on the same day. */
export function mergeUpstreams(ours, theirs) {
  const merged = { ...theirs };
  for (const [input, record] of Object.entries(ours)) {
    if (!merged[input] || record.lastGoodRead >= merged[input].lastGoodRead) merged[input] = record;
  }
  return merged;
}

/**
 * An error as the report and the log may show it: one short line without any address, because a private feed's URL
 * must never appear there, and an error may quote it, its host name or part of the file.
 */
function withoutAddresses(error) {
  return String(error?.message ?? error)
    .replace(/[a-z][a-z0-9+.-]*:\/\/[^\s"'<>]*/gi, '(address)')
    .replace(/\b(?:[a-z0-9_-]+\.)+[a-z0-9-]{2,}(?::\d+)?(?:\/[^\s"'<>]*)?/gi, '(address)')
    .replace(/\[?\b[0-9a-f]{0,4}(?::[0-9a-f]{0,4}){2,}\]?(?::\d+)?/gi, '(address)')
    .replace(/\b\d{1,3}(?:\.\d{1,3}){3}\b(?::\d+)?/g, '(address)')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);
}

/** The validators of a conditional request, the only things a record's `http` holds. */
const validators = (http) => Object.fromEntries(['etag', 'lastModified'].flatMap((name) => (typeof http?.[name] === 'string' ? [[name, http[name]]] : [])));

/**
 * Checks one input's result against its previous record: { record } for a good read, or { error }. A 304
 * (`notModified`) keeps the previous count and identifier. The Aggregate Repo has its own sanity check (aggregate.js).
 */
function judge({ input, entries, error, notModified, http, meta }, previous, { minEntryRatio, date }) {
  if (error !== undefined) return { error };
  if (!Array.isArray(entries)) return { error: 'it gave no list of Entries' };
  const count = notModified ? previous?.count ?? entries.length : entries.length;
  if (input !== AGGREGATE && previous && count < previous.count * minEntryRatio) {
    return { error: `it has ${count} Entries, fewer than ${minEntryRatio} of the previous ${previous.count}` };
  }
  const identifier = notModified ? previous?.identifier : meta?.identifier;
  return { record: { lastGoodRead: date, count, http: validators(http ?? (notModified ? previous?.http : undefined)), ...(identifier && { identifier }) } };
}

/**
 * Runs each Collector and merges what they give. `saved` is what upstreams.json held and `date` today. A feed that
 * fails is left out of the run, so that its Entries stay as the Entry archive has them; the Aggregate Repo's failure
 * is thrown. Returns { results, entries, listings, upstreams, failed }: the results of the good reads; their Entries
 * in one list, the Aggregate Repo's first and then each feed's in slug order, each in its own order; by Facts key the
 * inputs that listed it (`from`, with its position in each) and the `sourceSlug` of the feed among them; the records
 * to save; and { input, error, lastGoodRead } for each failed input.
 */
export async function collect(collectors, ctx, { saved = {}, date = new Date().toISOString().slice(0, 10) } = {}) {
  const all = [];
  for (const collector of collectors) {
    try {
      const { http, lastGoodRead, identifier } = saved[collector.id] ?? {};
      const state = { http: { ...http }, ...(lastGoodRead && { lastGoodRead }), ...(identifier && { identifier }) };
      all.push(...(await collector.collect({ ...ctx, state })));
    } catch (error) {
      if (collector.id === AGGREGATE) throw error;
      all.push({ input: collector.id, error });
    }
  }
  all.sort(byInput);
  const upstreams = { ...saved };
  const results = [];
  const failed = [];
  for (const result of all) {
    const { input } = result;
    const { record, error } = judge(result, saved[input], { minEntryRatio: ctx.config?.minEntryRatio, date });
    if (record) {
      upstreams[input] = record;
      results.push(result);
    } else if (input === AGGREGATE) {
      throw error;
    } else {
      const shown = withoutAddresses(error);
      failed.push({ input, error: shown, lastGoodRead: saved[input]?.lastGoodRead ?? null });
      ctx.log?.(`Could not read ${input}: ${shown}`);
    }
  }
  return { results, ...merge(results), upstreams: byKey(upstreams), failed };
}

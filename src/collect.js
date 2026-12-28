// Collect, the first step of a run (spec "Pipeline"). A Collector is `{ id, collect(ctx) }`; `collect` returns one
// result per input it reads: `{ input, entries, ... }`, where an Entry has the Aggregate Repo's shape.
import { factsKey } from './facts-store.js';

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

/**
 * Runs each Collector and merges what they give. Returns { results, entries, listings }: every input's result; their
 * Entries in one list, the Aggregate Repo's first and then each feed's in slug order, each in its own order; and by
 * Facts key the inputs that listed it (`from`, with its position in each) and the `sourceSlug` of the feed among them.
 */
export async function collect(collectors, ctx) {
  const results = [];
  for (const collector of collectors) results.push(...(await collector.collect(ctx)));
  results.sort(byInput);
  return { results, ...merge(results) };
}

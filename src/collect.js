// Collect, the first step of a run (spec "Pipeline"). A Collector is `{ id, collect(ctx) }`; `collect` returns one
// result per input it reads: `{ input, entries, ... }`, where an Entry has the Aggregate Repo's shape.

/**
 * Runs each Collector. Returns { results, entries }: every input's result, and their Entries in one list, input after
 * input, each in its own order.
 */
export async function collect(collectors, ctx) {
  const results = [];
  for (const collector of collectors) results.push(...(await collector.collect(ctx)));
  return { results, entries: results.flatMap((result) => result.entries ?? []) };
}

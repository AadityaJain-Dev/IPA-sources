// The Aggregate Repo: its Collector, and fetching, checking and cleaning it (spec "Pipeline").
import { readFileSync } from 'node:fs';
import { downloadOrigin } from './sources.js';

export class AggregateError extends Error {}

/** Downloads and parses the Aggregate Repo. Returns { data, text } (text is kept for the artifact). */
export async function fetchAggregate(url, { fetch = globalThis.fetch, userAgent = 'ipa-sources-bot', timeoutMs = 120000 } = {}) {
  let response;
  try {
    response = await fetch(url, { headers: { 'User-Agent': userAgent }, signal: AbortSignal.timeout(timeoutMs) });
  } catch (error) {
    throw new AggregateError(`Could not download the Aggregate Repo from ${url}: ${error.message}`);
  }
  if (!response.ok) {
    throw new AggregateError(`Could not download the Aggregate Repo from ${url}: HTTP ${response.status}`);
  }
  const text = await response.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch (error) {
    throw new AggregateError(`The Aggregate Repo is not valid JSON: ${error.message}`);
  }
  return { data, text };
}

/**
 * Refuses to continue when the Aggregate Repo looks broken, so yesterday's published files stay live.
 * `previousEntryCount` comes from the last published index.json (null on the first run).
 */
export function checkSanity(data, { previousEntryCount = null, minEntryRatio }) {
  if (data === null || typeof data !== 'object' || !Array.isArray(data.apps)) {
    throw new AggregateError('The Aggregate Repo has no "apps" list.');
  }
  data.apps.forEach((entry, index) => {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new AggregateError(`Entry ${index} is not an object.`);
    }
  });
  const entryCount = data.apps.length;
  if (entryCount === 0) throw new AggregateError('The Aggregate Repo has no Entries.');
  if (previousEntryCount && entryCount < previousEntryCount * minEntryRatio) {
    throw new AggregateError(
      `The Aggregate Repo has ${entryCount} Entries, fewer than half of the previous ${previousEntryCount}` +
        ` (minEntryRatio ${minEntryRatio}). Not publishing.`,
    );
  }
  return { entryCount };
}

/** Reads the Aggregate Repo from a local file or downloads it. Returns { data, text }. */
async function loadAggregate({ config, aggregateFile, fetch }) {
  if (aggregateFile) {
    const text = readFileSync(aggregateFile, 'utf8');
    return { data: JSON.parse(text), text };
  }
  return fetchAggregate(config.aggregateURL, { fetch, userAgent: config.ipaReads.userAgent });
}

/**
 * The Aggregate Repo as a Collector (src/collect.js). `previousEntryCount` is what the sanity check compares with; a
 * repo that fails it throws, which stops the run.
 */
export function aggregateCollector({ previousEntryCount = null } = {}) {
  return {
    id: 'aggregate',
    async collect({ config, aggregateFile, fetch }) {
      const { data, text } = await loadAggregate({ config, aggregateFile, fetch });
      checkSanity(data, { previousEntryCount, minEntryRatio: config.minEntryRatio });
      return [{ input: 'aggregate', entries: data.apps, text }];
    },
  };
}

function stripText(text, patterns) {
  if (typeof text !== 'string') return text;
  return patterns.reduce((current, pattern) => current.replace(pattern, ''), text);
}

/** Drops the Entries whose Download Origin is left out on purpose (`excludedOrigins` in config.json). */
export function includedEntries(entries, excludedOrigins = []) {
  const excluded = new Set(excludedOrigins.map((origin) => origin.toLowerCase()));
  return entries.filter((entry) => !excluded.has(downloadOrigin(entry.downloadURL ?? entry.versions?.[0]?.downloadURL)));
}

/** Returns a cleaned copy: no news, no excluded Entries, aggregator promo lines removed. The Source's own text is kept. */
export function cleanAggregate(data, { stripDescriptionPatterns = [], excludedOrigins = [] }) {
  const patterns = stripDescriptionPatterns.map((pattern) => new RegExp(pattern));
  const apps = includedEntries(data.apps, excludedOrigins).map((entry) => ({
    ...entry,
    localizedDescription: stripText(entry.localizedDescription, patterns),
    ...(entry.versionDescription !== undefined && {
      versionDescription: stripText(entry.versionDescription, patterns),
    }),
    versions: Array.isArray(entry.versions)
      ? entry.versions.map((version) => ({
          ...version,
          localizedDescription: stripText(version.localizedDescription, patterns),
        }))
      : entry.versions,
  }));
  return { ...data, news: [], apps };
}

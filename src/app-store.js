// The App Store lookup (spec "App Store lookup", ADR-0006): Apple's public lookup API, asked about the real bundle IDs
// the IPA facts hold. One record per bundle ID, in the Backend store app-store.jsonl. Answers are untrusted: only the
// keys in FIELDS are kept, each with its type checked.
import { limitedFetch, SLOW_DOWN } from './limited-fetch.js';
import { realClock } from './polite-fetch.js';

export const APP_STORE_FILE = 'app-store.jsonl';

const LOOKUP = 'https://itunes.apple.com/lookup';
/** Asked in this order, each for what the ones before lack. */
const STOREFRONTS = ['us', 'cn', 'jp', 'kr'];
const DAY = 86_400_000;
/** 200 results of about 10 KB each, with room to spare. */
const MAX_BYTES = 20_000_000;

const number = (value) => (Number.isFinite(value) ? value : undefined);
const id = (value) => (Number.isSafeInteger(value) && value > 0 ? value : undefined);
const text = (max) => (value) => (typeof value === 'string' && value.length <= max ? value : undefined);
const list = (value) => (Array.isArray(value) ? value.filter((item) => typeof item === 'string' && item.length <= 2000).slice(0, 50) : undefined);
const name = text(512);
const link = text(2000);

const FIELDS = Object.freeze({
  trackId: id,
  trackName: name,
  artistName: name,
  artistId: id,
  sellerName: name,
  primaryGenreId: id,
  primaryGenreName: name,
  genreIds: list,
  version: name,
  minimumOsVersion: name,
  releaseDate: name,
  currentVersionReleaseDate: name,
  price: number,
  currency: name,
  averageUserRating: number,
  userRatingCount: number,
  contentAdvisoryRating: name,
  trackViewUrl: link,
  description: text(20_000),
  // iPhone only: iPad screenshots have their own key, which is not kept.
  screenshotUrls: list,
});

export const KEPT_KEYS = Object.freeze(Object.keys(FIELDS));

/** A bundle ID that can stand in a comma-separated query. */
const askable = (bundleID) => typeof bundleID === 'string' && /^[A-Za-z0-9._-]{1,255}$/.test(bundleID);

/**
 * The bundle IDs to ask about now: every one with no record, then those checked `recheckAfterDays` or more ago, oldest
 * first and at most a thirtieth of all records (at least `minRechecksPerRun`).
 */
export function dueBundleIDs(records, bundleIDs, { now, config }) {
  const { recheckAfterDays, minRechecksPerRun } = config.appStore;
  const fresh = [];
  const old = [];
  for (const bundleID of [...new Set(bundleIDs)].filter(askable).sort()) {
    const record = records.get(bundleID);
    if (!record) fresh.push(bundleID);
    else {
      const checked = Date.parse(record.checkedAt ?? '') || 0;
      if (now - checked >= recheckAfterDays * DAY) old.push({ bundleID, checked });
    }
  }
  old.sort((a, b) => a.checked - b.checked);
  const cap = Math.max(minRechecksPerRun, Math.ceil(records.size / recheckAfterDays));
  return [...fresh, ...old.slice(0, cap).map((row) => row.bundleID)];
}

const chunks = (items, size) => Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));

/** The requests for one storefront: `id=` for the apps found there before, `bundleId=` for those never found. */
function requestsFor(country, { known, unknown }, size) {
  const byID = known.filter((record) => record.storefront === country);
  return [
    ...chunks(byID, size).map((records) => ({ country, param: 'id', values: records.map((record) => record.trackId), keys: records.map((record) => record.key) })),
    ...chunks(unknown, size).map((keys) => ({ country, param: 'bundleId', values: keys, keys })),
  ];
}

/** The results of one answer; throws when it is not the shape Apple sends. */
function parseAnswer(data) {
  if (data === null) throw new Error('answer too large');
  let body;
  try {
    body = JSON.parse(data.toString('utf8'));
  } catch {
    throw new Error('answer is not JSON');
  }
  if (!Array.isArray(body?.results)) throw new Error('answer has no results');
  return body.results.filter((result) => result !== null && typeof result === 'object' && id(result.trackId) !== undefined);
}

/** key → the result that answers for it. */
function matchResults(request, results) {
  const lower = (value) => String(value).toLowerCase();
  const answers = new Map(results.map((result) => [request.param === 'id' ? String(result.trackId) : lower(result.bundleId), result]));
  return new Map(request.keys.flatMap((key, i) => {
    const result = answers.get(lower(request.values[i]));
    return result ? [[key, result]] : [];
  }));
}

function foundRecord(key, result, { previous, storefront, at }) {
  const record = { key, status: 'ok', checkedAt: at, firstFoundAt: previous?.firstFoundAt ?? at, storefront };
  for (const [field, read] of Object.entries(FIELDS)) {
    const value = read(result[field]);
    if (value !== undefined) record[field] = value;
  }
  return record;
}

/**
 * Looks up what is due among `bundleIDs` and returns { records, stats }: a new map with the answers merged into
 * `records`, and what the run report says (requests made, bundle IDs found and missing, requests failed and why).
 * One request at a time, `appStore.delayMs` apart; a failed one is retried once after `appStore.retryAfterSeconds`,
 * and if it fails again its records stay as they were. It never throws for what Apple does.
 */
export async function lookUpApps({ records, bundleIDs, config, fetch = globalThis.fetch, clock = realClock, now = () => new Date(), stopSignal, hardSignal, log = () => {} }) {
  const { delayMs, retryAfterSeconds, idsPerRequest } = config.appStore;
  const { userAgent, timeoutMs } = config.ipaReads;
  const at = now().toISOString();
  const out = new Map(records);
  const stats = { requests: 0, found: 0, missing: 0, failed: 0, failures: [] };
  const due = dueBundleIDs(records, bundleIDs, { now: Date.parse(at), config });
  const known = due.map((key) => records.get(key)).filter((record) => record?.status === 'ok');
  let unknown = due.filter((key) => records.get(key)?.status !== 'ok');
  let nextStartAt = 0;
  let leftAlone = false;

  const stopped = () => stopSignal?.aborted || hardSignal?.aborted;
  const sleep = async (ms) => {
    if (ms > 0) await clock.sleep(ms, stopSignal);
  };

  /** One request and its retry: the results, or null when both failed or the run is stopping. */
  async function ask(request) {
    const url = new URL(LOOKUP);
    url.searchParams.set(request.param, request.values.join(','));
    url.searchParams.set('country', request.country);
    for (let attempt = 1; ; attempt += 1) {
      await sleep(nextStartAt - clock.now());
      if (stopped()) return null;
      nextStartAt = clock.now() + delayMs;
      stats.requests += 1;
      let status = null;
      let reason;
      try {
        const signal = () => AbortSignal.any([AbortSignal.timeout(timeoutMs), ...(hardSignal ? [hardSignal] : [])]);
        const { response, data } = await limitedFetch(url, { fetch, headers: { 'user-agent': userAgent }, signal, follow: (next) => next.origin === url.origin, maxHops: 2, maxBytes: MAX_BYTES });
        status = response.status;
        if (!response.ok) throw new Error(`HTTP ${status}`);
        return parseAnswer(data);
      } catch (error) {
        reason = status === null ? 'no answer' : error.message;
      }
      if (attempt === 2) {
        stats.failed += 1;
        if (!stats.failures.includes(reason)) stats.failures.push(reason);
        log(`App Store lookup failed (${reason}); ${request.keys.length} bundle IDs wait for the next run.`);
        leftAlone = SLOW_DOWN.includes(status);
        return null;
      }
      await sleep(retryAfterSeconds * 1000);
    }
  }

  for (const storefront of [...new Set([...STOREFRONTS, ...known.map((record) => record.storefront)])]) {
    const looked = STOREFRONTS.includes(storefront) ? unknown : [];
    for (const request of requestsFor(storefront, { known, unknown: looked }, idsPerRequest)) {
      if (leftAlone || stopped()) return { records: out, stats };
      const results = await ask(request);
      if (results === null) {
        // What this storefront lacks is unknown, so these are not asked further and get no `missing` record.
        unknown = unknown.filter((key) => !request.keys.includes(key));
        continue;
      }
      const answers = matchResults(request, results);
      for (const key of request.keys) {
        const result = answers.get(key);
        const previous = records.get(key);
        if (result) {
          out.set(key, foundRecord(key, result, { previous, storefront, at }));
          stats.found += 1;
        } else if (request.param === 'id') {
          out.set(key, { ...previous, checkedAt: at, missingSince: previous.missingSince ?? at });
          stats.missing += 1;
        }
      }
      unknown = unknown.filter((key) => !answers.has(key));
    }
  }
  for (const key of unknown) {
    out.set(key, { key, status: 'missing', checkedAt: at });
    stats.missing += 1;
  }
  return { records: out, stats };
}

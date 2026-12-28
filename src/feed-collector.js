// The Feed Collector: one Collector (src/collect.js) for each public feed of feeds.json (docs/design.md "Pipeline",
// "Collect"). A feed is third-party, untrusted data: parseFeed copies only what it has checked.
import { duplicateIdentifiers } from './feeds.js';
import { FEED_LIMITS, parseFeed } from './feed-parser.js';
import { internetCheck } from './host-state.js';
import { createPoliteFetch } from './polite-fetch.js';

/** A feed must not hold the daily run: it gives up on a host that asks to be left alone sooner than IPA reads do. */
const FEED_BACKOFF = { giveUpAfterMinutes: 5, maxWaitMinutes: 2 };

const shorter = (values, limits) => Object.fromEntries(Object.entries(values).map(([name, value]) => [name, Math.min(value, limits[name] ?? value)]));

/** The polite fetcher the feeds of one run share, so a host with several of them has one pause. */
function feedFetch({ config, fetch, hostState, clock, log }) {
  return createPoliteFetch({
    fetch,
    config: { ...config, hostBackoff: shorter(config.hostBackoff, FEED_BACKOFF), offline: shorter(config.offline, FEED_BACKOFF) },
    hostState,
    clock,
    log,
    checkInternet: internetCheck(config.aggregateURL, { fetch, userAgent: config.ipaReads.userAgent }),
  });
}

/** The archived Entries `input` listed at its last good read, in the order it had them. */
function archived(lines, input, lastGoodRead) {
  return [...lines.values()]
    .filter((line) => line.from[input] !== undefined && line.lastSeen >= lastGoodRead)
    .sort((a, b) => a.from[input] - b.from[input])
    .map((line) => line.entry);
}

/** The headers of a conditional request for what the saved `http` describes. */
const conditions = ({ etag, lastModified }) => ({
  ...(etag && { 'if-none-match': etag }),
  ...(lastModified && { 'if-modified-since': lastModified }),
});

/**
 * One Collector per public feed, in slug order; `feeds` is what loadFeeds gives. A feed that repeats the AltStore
 * `identifier` of an earlier one fails.
 */
export function feedCollectors(feeds) {
  let get;
  const identifiers = new Map(); // input → identifier, as read today or else at the last good read
  const repeats = (input) => duplicateIdentifiers([...identifiers].map(([name, identifier]) => ({ input: name, meta: { identifier } }))).some((result) => result.input === input);

  const read = async (input, slug, url, ctx) => {
    const { http = {}, lastGoodRead, identifier } = ctx.state;
    identifiers.set(input, identifier);
    // Asked conditionally only when there is something to list again on a 304.
    const known = lastGoodRead && (http.etag || http.lastModified) ? archived(ctx.archive.lines, input, lastGoodRead) : [];
    get ??= feedFetch(ctx);
    const { response, data } = await get(url, { maxBytes: FEED_LIMITS.text, headers: known.length ? conditions(http) : {}, label: slug });

    if (response.status === 304 && known.length) {
      return repeats(input) ? { input, error: REPEATED } : { input, notModified: true, entries: known };
    }
    if (response.status >= 300 && response.status < 400 && response.status !== 304) return { input, error: `HTTP ${response.status}, a redirect that is not followed` };
    if (!response.ok) return { input, error: `HTTP ${response.status}` };
    if (data === null) return { input, error: `over the ${FEED_LIMITS.text / 1024 / 1024} MB limit` };

    const { entries, meta, skipped } = parseFeed(data.toString('utf8'));
    identifiers.set(input, meta.identifier);
    if (!entries.length) {
      const why = skipped.map(({ reason, count }) => `${reason} ${count}`).join(', ');
      return { input, error: `it has no version to publish${why && ` (${why})`}` };
    }
    if (repeats(input)) return { input, error: REPEATED };
    const etag = response.headers.get('etag') ?? undefined;
    const lastModified = response.headers.get('last-modified') ?? undefined;
    return { input, entries, meta, skipped, http: { etag, lastModified } };
  };

  return feeds
    .filter((feed) => feed.url)
    .sort((a, b) => (a.slug < b.slug ? -1 : 1))
    .map(({ slug, url }) => {
      const id = `feed:${slug}`;
      return {
        id,
        async collect(ctx) {
          try {
            return [await read(id, slug, url, ctx)];
          } catch (error) {
            // The fetcher starts its messages with the slug, which the report already names.
            return [{ input: id, error: String(error.message).replace(`${slug}: `, '') }];
          }
        },
      };
    });
}

const REPEATED = 'its identifier repeats that of an earlier feed';

// Turning the text of one AltStore-format feed into Entries (.scratch/feed-collector/spec.md "Reading a feed").
// A feed is third-party, untrusted data: only known fields are copied, with checked types and capped sizes, so nothing
// later in the build meets an unexpected value.

export class FeedError extends Error {}

export const FEED_LIMITS = Object.freeze({
  /** Characters in a whole document; the fetcher allows as many bytes. */
  text: 40 * 1024 * 1024,
  /** Entries from one feed. */
  entries: 50_000,
  url: 8192,
  /** A value that identifies something (bundle ID, version, date): over this it is left out. */
  id: 256,
  /** Names and subtitles, and descriptions: over these they are cut. */
  name: 512,
  description: 20_000,
  screenshots: 50,
});

const HTTPS = /^https:\/\//i;
const WEB = /^https?:\/\//i;

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const compact = (object) => Object.fromEntries(Object.entries(object).filter(([, value]) => value !== undefined));
const numberAsText = (value) => (Number.isFinite(value) ? String(value) : value);

/** Text for people, cut to `max` characters without leaving half of a surrogate pair; undefined when there is none. */
function words(value, max) {
  if (typeof value !== 'string') return undefined;
  return value.trim().slice(0, max).replace(/[\uD800-\uDBFF]$/, '') || undefined;
}

/** Text that identifies something: left out when too long, never cut. */
function identity(value, max = FEED_LIMITS.id) {
  if (typeof value !== 'string') return undefined;
  const text = value.trim();
  return text && text.length <= max ? text : undefined;
}

/** The link as written, when it starts as `scheme` asks and is a URL. */
function link(value, scheme) {
  const url = identity(value, FEED_LIMITS.url);
  return url && scheme.test(url) && URL.canParse(url) ? url : undefined;
}

/** The path part of a GitHub release download link, up to any query or fragment. */
const GITHUB_RELEASE = /^(https:\/\/github\.com\/[^/?#]+\/[^/?#]+\/releases\/download\/)([^?#]*)/i;

/**
 * A download link as the Aggregate Repo writes it, so that one file has one Facts key: in a GitHub release link a feed
 * may write `%40` for `@` (the AppTesters feed does), and GitHub serves the same file under both.
 */
const downloadLink = (value) => link(value, HTTPS)?.replace(GITHUB_RELEASE, (_, start, path) => start + path.replaceAll('%40', '@'));

/** A size in bytes, given as a number or a string of digits. */
function bytes(value) {
  const number = typeof value === 'string' && /^\s*\d+\s*$/.test(value) ? Number(value) : value;
  return Number.isSafeInteger(number) && number >= 0 ? number : undefined;
}

function list(items, clean) {
  if (!Array.isArray(items)) return undefined;
  const kept = items.slice(0, FEED_LIMITS.screenshots).map(clean).filter((item) => item !== undefined);
  return kept.length ? kept : undefined;
}

function screenshot(item) {
  if (typeof item === 'string') return link(item, WEB);
  const imageURL = link(item?.imageURL, WEB);
  if (!imageURL) return undefined;
  const size = (value) => (Number.isSafeInteger(value) ? value : undefined);
  return compact({ imageURL, width: size(item.width), height: size(item.height) });
}

/** `screenshots` in either shape AltStore reads: a list, or { iphone, ipad }. */
function screenshots(value) {
  if (!isObject(value)) return list(value, screenshot);
  const groups = compact({ iphone: list(value.iphone, screenshot), ipad: list(value.ipad, screenshot) });
  return Object.keys(groups).length ? groups : undefined;
}

/** The fields of an app that all its Entries share. */
const appFields = (app) =>
  compact({
    name: words(app.name, FEED_LIMITS.name),
    bundleIdentifier: identity(app.bundleIdentifier),
    developerName: words(app.developerName, FEED_LIMITS.name),
    subtitle: words(app.subtitle, FEED_LIMITS.name),
    localizedDescription: words(app.localizedDescription, FEED_LIMITS.description),
    iconURL: link(app.iconURL, WEB),
    tintColor: identity(app.tintColor),
    category: identity(app.category),
    screenshots: screenshots(app.screenshots),
    screenshotURLs: list(app.screenshotURLs, (url) => link(url, WEB)),
  });

/**
 * An app's versions: its `versions` list, or else the older flat fields on the app itself as a list of one. The two
 * feed shapes differ only here.
 */
function versionsOf(app) {
  if (Array.isArray(app.versions) && app.versions.length) return app.versions;
  const { version, buildVersion, versionDate, versionDescription, downloadURL, size, minOSVersion } = app;
  return [{ version, buildVersion, date: versionDate, localizedDescription: versionDescription, downloadURL, size, minOSVersion }];
}

/** One Entry in the Aggregate Repo's shape: the app's fields, one item in `versions`, and that item's flat copies. */
function entryOf(fields, given, downloadURL) {
  const published = compact({
    version: identity(numberAsText(given.version)),
    buildVersion: identity(numberAsText(given.buildVersion)),
    date: identity(given.date),
    localizedDescription: words(given.localizedDescription, FEED_LIMITS.description),
    downloadURL,
    size: bytes(given.size),
    minOSVersion: identity(numberAsText(given.minOSVersion)),
  });
  const { version, buildVersion, date, size, minOSVersion } = published;
  return { ...fields, versions: [published], ...compact({ version, buildVersion, versionDate: date, downloadURL, size, minOSVersion }) };
}

function parseDocument(text) {
  if (typeof text !== 'string') throw new FeedError('not a feed: no text');
  if (text.length > FEED_LIMITS.text) throw new FeedError('not a feed: over the size limit');
  let data;
  try {
    data = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    // JSON.parse's message quotes the document, which must not reach a log: a private feed's can hold its URL.
    throw new FeedError('not a feed: not valid JSON');
  }
  if (!isObject(data) || !Array.isArray(data.apps)) throw new FeedError('not a feed: no "apps" list');
  return data;
}

/**
 * Parses one feed. Returns { entries, meta, skipped }:
 * - `entries`: one Entry per version, in feed order;
 * - `meta`: the feed's `name`, `identifier`, `iconURL` and `website`, each null when missing;
 * - `skipped`: what was left out, as [{ reason, count }]. Reasons never quote the feed.
 * Throws FeedError only for a document that is not a feed.
 */
export function parseFeed(text) {
  const data = parseDocument(text);
  const entries = [];
  const counts = new Map();
  const skip = (reason) => counts.set(reason, (counts.get(reason) ?? 0) + 1);
  for (const app of data.apps) {
    if (!isObject(app)) {
      skip('app is not an object');
      continue;
    }
    let fields;
    for (const version of versionsOf(app)) {
      if (!isObject(version)) {
        skip('version is not an object');
        continue;
      }
      const downloadURL = downloadLink(version.downloadURL);
      if (!downloadURL) skip('no HTTPS downloadURL');
      else if (entries.length >= FEED_LIMITS.entries) skip(`over the limit of ${FEED_LIMITS.entries} versions`);
      else entries.push(entryOf((fields ??= appFields(app)), version, downloadURL));
    }
  }
  const meta = {
    name: words(data.name, FEED_LIMITS.name) ?? null,
    identifier: identity(data.identifier) ?? null,
    iconURL: link(data.iconURL, WEB) ?? null,
    website: link(data.website, WEB) ?? null,
  };
  return { entries, meta, skipped: [...counts].map(([reason, count]) => ({ reason, count })) };
}

// feeds.json: the feeds contributors add, one line each, and the slug rules (spec "Feeds").
// The file arrives by pull request from strangers, so a refusal names the line and the slug at fault. The feeds
// themselves are read by src/feed-collector.js.
import { readFile } from 'node:fs/promises';
import { DEVELOPER_PREFIX, UNCLASSIFIED } from './sources.js';
import { slugify } from './text.js';

export class FeedsError extends Error {}

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const MIN_LENGTH = 3;
const MAX_LENGTH = 40;
/** A slug made of these words alone says nothing about whose feed it is. */
const GENERIC_WORDS = ['repo', 'ipa', 'ipas', 'source', 'store', 'library'];
/** A line as feeds.json is meant to hold it: a brace, or one "slug": "value" pair. */
const ENTRY_LINE = /^\s*(\{\s*\}?|\}|"[^"]*"\s*:\s*"[^"]*"\s*,?)?\s*$/;

/** Throws a FeedsError unless the slug passes the rules that a file can show. */
export function checkSlug(slug) {
  const refuse = (why) => {
    throw new FeedsError(`The slug ${JSON.stringify(slug)} ${why}`);
  };
  if (typeof slug !== 'string' || !SLUG.test(slug)) refuse('is not valid: use lowercase letters, digits and single dashes.');
  if (slug.length < MIN_LENGTH || slug.length > MAX_LENGTH) refuse(`has ${slug.length} characters: use ${MIN_LENGTH} to ${MAX_LENGTH}.`);
  if (slug === UNCLASSIFIED.slug) refuse('is reserved.');
  if (slug.startsWith(DEVELOPER_PREFIX)) refuse(`starts with "${DEVELOPER_PREFIX}", which is reserved for Developer Sources.`);
  if (slug.split('-').every((word) => GENERIC_WORDS.includes(word))) {
    refuse(`holds only generic words (${GENERIC_WORDS.join(', ')}): add one that says whose feed it is.`);
  }
}

/** A slug made from a feed's `name` that passes checkSlug, or null when the name gives none. */
export function suggestSlug(name) {
  if (typeof name !== 'string') return null;
  let slug = slugify(name.replace(/['`´ʼ‘’′]/g, ''), { maxLength: Infinity });
  if (slug.length > MAX_LENGTH) {
    const dash = slug.lastIndexOf('-', MAX_LENGTH);
    slug = slug.slice(0, dash > 0 ? dash : MAX_LENGTH);
  }
  try {
    checkSlug(slug);
  } catch {
    return null;
  }
  return slug;
}

/** The top-level keys of a valid JSON object in file order, with their lines. JSON.parse keeps only one of two equal keys. */
function topLevelKeys(text) {
  const keys = [];
  let depth = 0;
  let line = 1;
  let last;
  // A JSON string holds no raw line break, so every "\n" seen here is between tokens.
  for (const [token] of text.matchAll(/"[^"\\]*(?:\\.[^"\\]*)*"|[{}[\]:]|\n/g)) {
    if (token === '\n') line += 1;
    else if (token === '{' || token === '[') depth += 1;
    else if (token === '}' || token === ']') depth -= 1;
    else if (token !== ':') last = { slug: JSON.parse(token), line };
    else if (depth === 1) keys.push(last);
  }
  return keys;
}

function parse(text) {
  try {
    return JSON.parse(text);
  } catch (error) {
    let { message } = error;
    // Not every JSON.parse message says where; then it is the first line that is not shaped like an entry.
    if (!/\(line \d+/.test(message)) {
      const index = text.split('\n').findIndex((line) => !ENTRY_LINE.test(line));
      if (index >= 0) message += ` (line ${index + 1})`;
    }
    throw new FeedsError(`feeds.json is not valid JSON: ${message}`);
  }
}

/** The address a request for the URL goes to: the fragment is never sent. */
export function requestURL(value) {
  const url = new URL(value);
  url.hash = '';
  return url.href;
}

/**
 * Reads and validates feeds.json. `sources` is the loaded sources.json (loadSources), and `aggregateURL` the
 * Aggregate Repo's. Returns the feeds in slug order as { slug, url, known }, or { slug, private: true, known } for a
 * feed whose URL is in the Backend. `known` says that sources.json has the slug.
 */
export async function loadFeeds(path, { sources, aggregateURL }) {
  if (!aggregateURL) throw new TypeError('loadFeeds needs the Aggregate Repo URL (config.aggregateURL).');
  let text;
  try {
    text = (await readFile(path, 'utf8')).replace(/^\uFEFF/, '');
  } catch (error) {
    throw new FeedsError(`Could not read feeds.json: ${error.message}`);
  }
  const file = parse(text);
  if (file === null || typeof file !== 'object' || Array.isArray(file)) {
    throw new FeedsError('feeds.json must be an object of "slug": "URL" (or "private") pairs, such as {}.');
  }

  const keys = topLevelKeys(text);
  const fail = (line, message) => {
    throw new FeedsError(`feeds.json line ${line}: ${message}`);
  };

  const lines = new Map();
  for (const { slug, line } of keys) {
    if (lines.has(slug)) fail(line, `The slug ${JSON.stringify(slug)} is listed twice (first on line ${lines.get(slug)}).`);
    lines.set(slug, line);
  }

  const urls = new Map();
  const aggregate = requestURL(aggregateURL);
  return keys.map(({ slug, line }, index) => {
    try {
      checkSlug(slug);
    } catch (error) {
      fail(line, error.message);
    }
    const named = `The slug ${JSON.stringify(slug)}`;
    const previous = keys[index - 1]?.slug;
    if (previous > slug) fail(line, `${named} is out of order: it belongs before ${JSON.stringify(previous)}. Keys are sorted by slug.`);

    const value = file[slug];
    const known = sources.bySlug.has(slug);
    if (value === 'private') return { slug, private: true, known };
    // The value is not echoed: it may be an address its owner did not mean to show.
    if (typeof value !== 'string' || !URL.canParse(value) || new URL(value).protocol !== 'https:') {
      fail(line, `${named} needs an https URL or "private".`);
    }
    const { username, password } = new URL(value);
    if (username || password) fail(line, `${named} needs a URL without a login in it.`);
    const url = requestURL(value);
    if (url === aggregate) fail(line, `${named} points at the Aggregate Repo, which is already read.`);
    if (urls.has(url)) fail(line, `${named} has the same URL as ${JSON.stringify(urls.get(url))}: list each feed once.`);
    urls.set(url, slug);
    return { slug, url: value, known };
  });
}

/**
 * The feed results whose AltStore `identifier` repeats that of an earlier feed in slug order. `results` are Collector
 * results ({ input: "feed:<slug>", meta: { identifier } }); one without an identifier is not compared.
 */
export function duplicateIdentifiers(results) {
  const seen = new Set();
  return results
    .filter((result) => result.input.startsWith('feed:') && typeof result.meta?.identifier === 'string' && result.meta.identifier !== '')
    .sort((a, b) => (a.input < b.input ? -1 : 1))
    .filter(({ meta }) => {
      const repeated = seen.has(meta.identifier);
      seen.add(meta.identifier);
      return repeated;
    });
}

// `npm run source:check`: one feed, checked before it is added to feeds.json (docs/design.md "source:check").
// It reads only public data (the Aggregate Repo, the feed, our published files, the listed public feeds and up to
// three IPAs), writes nothing and uses no token. The feed and everything in it come from a stranger.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { includedEntries } from './aggregate.js';
import { loadConfig } from './config.js';
import { factsKey } from './facts-store.js';
import { FEED_LIMITS, FeedError, parseFeed } from './feed-parser.js';
import { checkSlug, loadFeeds, requestURL, suggestSlug } from './feeds.js';
import { limitedFetch } from './limited-fetch.js';
import { realClock } from './polite-fetch.js';
import { escapeMarkdown } from './site.js';
import { buildSourceFile, cleanURL } from './source-file.js';
import { classifyEntries, DEVELOPER_PREFIX, loadSources, UNCLASSIFIED } from './sources.js';
import { loadTrust } from './trust.js';
import { emptyRegistry, groupVariants } from './variants.js';

const ROOT = new URL('../', import.meta.url);
const TIMEOUT_MS = 15_000;
/** The Aggregate Repo is about 25 MB, more than a slow line can bring in 15 s. */
const AGGREGATE_TIMEOUT_MS = 120_000;
const DATA_BYTES = 100 * 1024 * 1024;
const ROBOTS_BYTES = 512 * 1024;
const IPA_SAMPLES = 3;
const SEED_ABOVE = 1000;
const LISTED = 30;
/** The answers with which a host asks to be left alone. */
const BLOCKED = [403, 429, 503];

/** A request that brought nothing usable: a network failure, never a pass. */
class NetworkError extends Error {}

/** Third-party text for a line of the report: one line, no Markdown, nobody mentioned. */
const shown = (value) => escapeMarkdown(String(value ?? '').slice(0, 200).replace(/\p{Cc}/gu, ' ')).replace(/@/g, '@\u200B');
/** A URL for the report, as the parser writes it, so it holds no line break or backtick. */
const code = (url) => `\`${(URL.canParse(url) ? new URL(url).href : 'not a URL').replace(/`/g, '%60')}\``;
const isHttps = (url) => URL.canParse(url) && new URL(url).protocol === 'https:';

/**
 * The one way out to the network: requests go one at a time, `ipaReads.delayMs` apart, with a timeout and the bot
 * User-Agent, HTTPS only, and a host that asks to be left alone is not asked again.
 */
function createGet({ fetch, clock, config }) {
  const { userAgent, delayMs } = config.ipaReads;
  const blocked = new Set();
  let nextAt = 0;
  let queue = Promise.resolve();
  const paced = async (url, init) => {
    const host = new URL(url).hostname;
    if (blocked.has(host)) throw new NetworkError(`${host} asked to be left alone, so it was not asked again`);
    if (nextAt > clock.now()) await clock.sleep(nextAt - clock.now());
    nextAt = clock.now() + delayMs;
    const response = await fetch(url, init);
    if (BLOCKED.includes(response.status)) blocked.add(host);
    return response;
  };
  return (address, { maxBytes, headers, timeoutMs = TIMEOUT_MS, read } = {}) => {
    const run = async () => {
      if (!isHttps(address)) throw new NetworkError('not an HTTPS URL');
      try {
        const options = {
          headers: { ...headers, 'user-agent': userAgent },
          signal: () => AbortSignal.timeout(timeoutMs),
          follow: (next) => next.protocol === 'https:',
          maxHops: 5,
        };
        if (!read) return await limitedFetch(address, { ...options, fetch: paced, maxBytes });
        // `read` takes what it wants from the body itself.
        let taken;
        const result = await limitedFetch(address, {
          ...options,
          maxBytes: 0,
          fetch: async (url, init) => {
            const response = await paced(url, init);
            if (!response.ok) return response;
            taken = await read(response);
            return new Response(null, { status: response.status, headers: response.headers });
          },
        });
        return { ...result, data: taken };
      } catch (error) {
        if (error instanceof NetworkError) throw error;
        if (error?.name === 'TimeoutError') throw new NetworkError(`no answer within ${timeoutMs} ms`);
        throw new NetworkError(error?.cause?.code ?? error?.message ?? 'connection failed');
      }
    };
    const result = queue.then(run);
    queue = result.catch(() => {});
    return result;
  };
}

/** Whether `path` matches a robots.txt pattern: `*` is anything, a last `$` is the end. No regex: the text is untrusted. */
function matches(pattern, path) {
  const anchored = pattern.endsWith('$');
  const parts = (anchored ? pattern.slice(0, -1) : pattern).split('*');
  if (!path.startsWith(parts[0])) return false;
  let at = parts[0].length;
  for (let i = 1; i < parts.length; i += 1) {
    if (anchored && i === parts.length - 1) return path.length - parts[i].length >= at && path.endsWith(parts[i]);
    const found = path.indexOf(parts[i], at);
    if (found === -1) return false;
    at = found + parts[i].length;
  }
  return !anchored || at === path.length;
}

/** Whether robots.txt lets `agent` ask for `path`: the longest matching rule of our group, or else of `*`, wins. */
export function robotsAllows(text, path, agent) {
  const groups = [];
  let group = null;
  let naming = false;
  for (const line of String(text).split(/\r\n|\r|\n/)) {
    const [, field, value] = /^\s*([a-z-]+)\s*:\s*([^#]*)/i.exec(line) ?? [];
    if (!field) continue;
    const key = field.toLowerCase();
    if (key === 'user-agent') {
      if (!naming) groups.push((group = { agents: [], rules: [] }));
      group.agents.push(value.trim().toLowerCase());
      naming = true;
    } else if (key === 'allow' || key === 'disallow') {
      naming = false;
      if (group && value.trim()) group.rules.push({ allow: key === 'allow', pattern: value.trim() });
    }
  }
  const name = agent.toLowerCase();
  const ours = groups.filter((g) => g.agents.some((a) => a !== '*' && a && name.includes(a)));
  const rules = (ours.length ? ours : groups.filter((g) => g.agents.includes('*'))).flatMap((g) => g.rules);
  let best = null;
  for (const rule of rules) {
    if (!matches(rule.pattern, path)) continue;
    if (!best || rule.pattern.length > best.pattern.length || (rule.pattern.length === best.pattern.length && rule.allow)) best = rule;
  }
  return best?.allow ?? true;
}

async function checkRobots(get, url, agent) {
  const { origin, pathname, search } = new URL(url);
  const { response, data } = await get(`${origin}/robots.txt`, { maxBytes: ROBOTS_BYTES });
  // A host without the file allows everything; one that cannot say has not allowed it.
  if (response.status >= 500 || response.status === 429) {
    throw new NetworkError(`robots.txt: HTTP ${response.status}`);
  }
  return !response.ok || robotsAllows(data?.toString('utf8') ?? '', `${pathname}${search}`, agent);
}

/** The body of a JSON file we need, or a NetworkError naming what could not be read. */
async function readJSON(get, url, what, options) {
  try {
    const { response, data } = await get(url, { maxBytes: DATA_BYTES, ...options });
    if (!response.ok) throw new NetworkError(`HTTP ${response.status}`);
    if (!data) throw new NetworkError('over the size limit');
    return JSON.parse(data.toString('utf8'));
  } catch (error) {
    throw new NetworkError(`${what} could not be read: ${error.message}`);
  }
}

/** Where every published Entry is: Facts key → slug, and the published slugs. */
async function readPublished(get, baseURL) {
  const index = await readJSON(get, `${baseURL}/index.json`, 'The published index.json');
  if (!Array.isArray(index?.sources)) throw new NetworkError('The published index.json could not be read: no "sources" list');
  const byKey = new Map();
  for (const { slug } of index.sources) {
    if (typeof slug !== 'string' || !/^[a-z0-9-]+$/.test(slug)) continue;
    const file = await readJSON(get, `${baseURL}/sources/${slug}.json`, `The published Source File ${slug}`);
    for (const app of file?.apps ?? []) {
      for (const version of app?.versions ?? []) {
        if (version?.downloadURL) byKey.set(factsKey(cleanURL(version.downloadURL)), slug);
      }
    }
  }
  return byKey;
}

const keyOf = (url) => factsKey(cleanURL(url) ?? url);
const urlOf = (entry) => entry.downloadURL ?? entry.versions?.[0]?.downloadURL;

/** Entry → the slug its Download Origin gives it: sources.json's, a Developer Source's, or Unclassified. */
function slugsByRule(entries, sources) {
  const slugs = new Map();
  for (const [slug, list] of classifyEntries(entries, sources).bySlug) {
    for (const entry of list) slugs.set(entry, slug);
  }
  return slugs;
}

/** Where the Aggregate Repo's own Entries go: Facts key → slug. */
async function readAggregate(get, config, sources) {
  const data = await readJSON(get, config.aggregateURL, 'The Aggregate Repo', { timeoutMs: AGGREGATE_TIMEOUT_MS });
  if (!Array.isArray(data?.apps)) throw new NetworkError('The Aggregate Repo could not be read: no "apps" list');
  const entries = includedEntries(data.apps.filter((entry) => entry && typeof entry === 'object'), config.excludedOrigins);
  return new Map([...slugsByRule(entries, sources)].map(([entry, slug]) => [keyOf(urlOf(entry)), slug]));
}

/** Fetches and parses the feed. Returns it, or null after saying why it is refused. */
async function readFeed(get, url, config, report) {
  const agent = config.ipaReads.userAgent;
  if (!(await checkRobots(get, url, agent))) return report.fail('The host\'s robots.txt disallows the feed.');
  const { response, url: final, data } = await get(url, { maxBytes: FEED_LIMITS.text });
  if (final.href !== new URL(url).href && !(await checkRobots(get, final.href, agent))) {
    return report.fail('The feed redirects to an address that the host\'s robots.txt disallows.');
  }
  if (!response.ok) {
    if (response.headers.get('cf-mitigated')) return report.fail(`The feed is behind a bot check (HTTP ${response.status}).`);
    if (response.status >= 300 && response.status < 400) return report.fail('The feed redirects too often, or away from HTTPS.');
    return report.fail(`The feed could not be read: HTTP ${response.status}.`);
  }
  if (!data) return report.fail(`The feed is over the ${FEED_LIMITS.text / 1024 / 1024} MB limit.`);
  const text = data.toString('utf8');
  if (/^\uFEFF?\s*</.test(text)) return report.fail('Not a feed: it is a web page (a bot check, a login or a landing page).');
  try {
    const feed = parseFeed(text);
    return feed.entries.length ? feed : report.fail('Not a feed to add: it has no version with an HTTPS downloadURL.');
  } catch (error) {
    if (!(error instanceof FeedError)) throw error;
    // The parser's messages never quote the document.
    return report.fail(`The document is ${error.message}.`);
  }
}

/** The apps the build would leave out, found with the build's own rules on the feed as it stands. */
function checkApps(feed, slug, config, report) {
  const source = { slug, name: feed.meta.name ?? slug, kind: 'repository', match: [] };
  const grouped = groupVariants(slug, feed.entries, { facts: new Map(), registry: emptyRegistry(), config });
  const { dropped } = buildSourceFile(source, grouped, { config, facts: new Map() });
  const nameless = feed.entries.filter((entry) => !entry.bundleIdentifier).length;
  for (const { reason, count } of feed.skipped) report.warn(`${count} skipped: ${reason}.`);
  if (nameless) report.warn(`${nameless} versions are of apps without a bundleIdentifier, and are dropped until their IPA is read.`);
  const lines = dropped.map((d) => `${d.versionsOnly ? 'Versions of' : 'App'} ${shown(d.name || d.id)} would be dropped as things stand: ${shown([...new Set(d.problems.map((p) => p.replace(/^.*\): /, '')))].slice(0, 3).join('; '))}`);
  lines.slice(0, LISTED).forEach((line) => report.warn(line));
  if (lines.length > LISTED) report.warn(`…and ${lines.length - LISTED} more apps.`);
}

/** The first bytes of an IPA, asked for as a range; a host that ignores it has the rest of its answer cancelled. */
async function firstBytes(response) {
  const reader = response.body?.getReader();
  const chunks = [];
  let size = 0;
  while (reader && size < 4) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.length;
  }
  await reader?.cancel().catch(() => {});
  return Buffer.concat(chunks).subarray(0, 4);
}

async function checkIPAs(get, entries, report) {
  const urls = [...new Set(entries.map(urlOf))].slice(0, IPA_SAMPLES);
  let good = 0;
  report.section('IPAs');
  for (const url of urls) {
    let problem = null;
    try {
      const { response, data } = await get(url, { headers: { range: 'bytes=0-3', 'accept-encoding': 'identity' }, read: firstBytes });
      if (!response.ok) problem = `HTTP ${response.status}`;
      else if (data.toString('latin1', 0, 2) !== 'PK') problem = 'not an IPA (a login, a CAPTCHA or a landing page?)';
    } catch (error) {
      if (!(error instanceof NetworkError)) throw error;
      problem = error.message;
    }
    if (problem) report.warn(`IPA ${code(url)}: ${shown(problem)}`);
    else good += 1;
  }
  report.line(`- ${good} of ${urls.length} tried answered with an IPA.`);
  if (!good) report.fail('None of the IPAs tried could be read.');
}

/** Listed public feeds are read for their `identifier`, which only the feed itself says. */
async function checkIdentifier(get, identifier, others, report) {
  if (!identifier) return report.warn('The feed has no identifier.');
  let unseen = 0;
  for (const other of others) {
    if (other.private) {
      unseen += 1;
      continue;
    }
    try {
      const { response, data } = await get(other.url, { maxBytes: FEED_LIMITS.text });
      if (!response.ok || !data) throw new NetworkError(`HTTP ${response.status}`);
      if (parseFeed(data.toString('utf8')).meta.identifier === identifier) {
        report.fail(`The identifier ${shown(identifier)} is already listed, by ${other.slug}.`);
      }
    } catch (error) {
      if (!(error instanceof NetworkError || error instanceof FeedError)) throw error;
      report.warn(`Identifier not compared with ${other.slug}: that feed could not be read (${shown(error.message)}).`);
    }
  }
  if (unseen) report.line(`- Identifier not compared with ${unseen} private feeds.`);
  return undefined;
}

/** The report of one feed, in Markdown. Every line starts with fixed text. */
function createReport(url) {
  const failures = [];
  const warnings = [];
  const body = [];
  return {
    fail(message) {
      failures.push(message);
      return null;
    },
    warn: (message) => warnings.push(message),
    line: (text) => body.push(text),
    section: (title) => body.push('', `### ${title}`, ''),
    get failed() {
      return failures.length > 0;
    },
    text() {
      const list = (title, items) => (items.length ? ['', `### ${title}`, '', ...items.map((item) => `- ${item}`)] : []);
      return `${['## source:check', '', `Feed: ${code(url)}`, `**${failures.length ? 'Failed' : 'Passed'}**`, ...list('Failures', failures), ...list('Warnings', warnings), ...body].join('\n')}\n`;
    },
  };
}

/**
 * Checks one feed. `slug` is the one asked for, if any. `shared` holds what every feed of a run is checked against,
 * read once. Returns the report.
 */
async function checkFeed(url, slug, shared) {
  const { get, config, sources, feeds, trust } = shared;
  const report = createReport(url);
  try {
    if (!isHttps(url)) {
      report.fail('The feed URL must be HTTPS.');
      return report;
    }
    const address = requestURL(url);
    if (address === requestURL(config.aggregateURL)) {
      report.fail('That is the Aggregate Repo, which is already read.');
      return report;
    }
    // The line being added is in feeds.json too, and is not a duplicate of itself.
    const own = feeds.find((f) => !f.private && f.slug === slug && requestURL(f.url) === address);
    const same = feeds.find((f) => !f.private && f !== own && requestURL(f.url) === address);
    if (same) report.fail(`The feed URL is already listed, as ${same.slug}. If that is the line you are adding, pass --slug ${same.slug}.`);
    const taken = slug === undefined ? undefined : feeds.find((f) => f.slug === slug && f !== own);
    if (taken?.private) report.fail(`The slug ${slug} is already listed, for a private feed.`);
    else if (taken) report.warn(`feeds.json has another URL under ${slug}: this one would replace it.`);

    let feed;
    try {
      feed = await readFeed(get, address, config, report);
    } catch (error) {
      if (!(error instanceof NetworkError)) throw error;
      report.fail(`Network failure, the feed could not be read: ${shown(error.message)}`);
      return report;
    }

    let slugError = null;
    if (slug !== undefined) {
      try {
        checkSlug(slug);
      } catch (error) {
        slugError = shown(error.message);
        report.fail(slugError);
      }
    }
    const fromName = suggestSlug(feed?.meta.name);
    if (!feed) {
      if (slugError) report.line('- No suggestion: the feed could not be read.');
      return report;
    }

    shared.published ??= await readPublished(get, config.baseURL);
    shared.aggregate ??= await readAggregate(get, config, sources);
    const { published, aggregate } = shared;

    // One Entry per Facts key, as the build merges them.
    const entries = [...new Map(feed.entries.map((entry) => [keyOf(entry.downloadURL), entry])).entries()];
    const included = new Set(includedEntries(feed.entries, config.excludedOrigins));
    const rules = slugsByRule(feed.entries, sources);
    const named = (name) => name !== UNCLASSIFIED.slug && !name.startsWith(DEVELOPER_PREFIX);
    // The Source each Entry belongs to already: where it is published, or else where its Download Origin puts it.
    const owners = new Map();
    for (const [key, entry] of entries) {
      if (!included.has(entry)) continue;
      const owner = published.get(key) ?? rules.get(entry);
      if (named(owner)) owners.set(owner, (owners.get(owner) ?? 0) + 1);
    }
    const majority = [...owners].find(([, count]) => count * 2 > entries.length)?.[0];
    const chosen = slug !== undefined && !slugError ? slug : (majority ?? fromName);

    report.section('Feed');
    report.line(`- Name: ${shown(feed.meta.name ?? 'none')}`);
    report.line(`- Identifier: ${shown(feed.meta.identifier ?? 'none')}`);
    report.line(`- ${feed.entries.length} versions.`);

    report.section('Slug');
    report.line(`- Suggested from the feed's name: ${fromName ? `\`${fromName}\`` : 'none, the name gives no usable one'}`);
    if (chosen) report.line(`- Checked as: \`${chosen}\`${slug === undefined && chosen === majority ? ', the existing slug of the Source these Entries are in: use it' : ''}`);
    if (!chosen) report.fail('No slug could be made from the name: pass --slug.');
    else if (sources.bySlug.has(chosen)) {
      // The slug of a Source that the Aggregate Repo carries: the Download Origins have to agree.
      const counts = new Map();
      for (const [key, entry] of entries) {
        const name = rules.get(entry);
        if (included.has(entry) && sources.bySlug.has(name) && named(name)) counts.set(name, (counts.get(name) ?? 0) + 1);
      }
      const mine = counts.get(chosen) ?? 0;
      if (!mine || [...counts.values()].some((count) => count > mine)) {
        const where = new Map();
        for (const [key, entry] of entries) {
          const name = published.get(key) ?? rules.get(entry);
          where.set(name, (where.get(name) ?? 0) + 1);
        }
        report.fail(`The slug ${chosen} is a Source the Aggregate Repo already carries, and these Entries do not belong to it. They belong to: ${[...where].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([name, count]) => `${name} (${count})`).join(', ')}.`);
      }
    } else if (majority && majority !== chosen) {
      report.fail(`Most of these Entries are of the Source \`${majority}\`, which keeps its slug: use it instead of \`${chosen}\`.`);
    }
    if (chosen && fromName && chosen !== fromName && !sources.bySlug.has(chosen)) report.warn(`The slug ${chosen} is not the one made from the feed's name (${fromName}).`);

    await checkIdentifier(get, feed.meta.identifier, feeds.filter((f) => f !== own && f !== taken && f !== same), report);
    checkApps(feed, chosen ?? 'new-feed', config, report);

    // Where its Entries land. Published ones stay; an Aggregate Repo Entry never moves to a feed's Source.
    const lands = new Map();
    let unread = 0;
    let excluded = 0;
    for (const [key, entry] of entries) {
      const at = published.get(key);
      if (!at) unread += 1;
      if (!at && !included.has(entry)) {
        excluded += 1;
        continue;
      }
      let name = at ?? aggregate.get(key) ?? rules.get(entry);
      if (!at && !aggregate.has(key) && name === UNCLASSIFIED.slug) name = chosen ?? 'the new Source';
      const row = lands.get(name) ?? { stay: 0, new: 0 };
      row[at ? 'stay' : 'new'] += 1;
      lands.set(name, row);
    }
    report.section('Where its Entries land');
    report.line('Entries already published stay where they are.');
    report.line('');
    report.line('| Source | Already published (stay) | New |');
    report.line('|---|---|---|');
    for (const [name, row] of [...lands].sort((a, b) => b[1].stay + b[1].new - a[1].stay - a[1].new)) {
      report.line(`| ${name} | ${row.stay} | ${row.new} |`);
    }
    if (excluded) report.line(`\n${excluded} Entries are from excluded origins and are not published.`);
    const newSource = chosen ?? 'the new Source';
    if (lands.has(newSource) && !(chosen && trust.rated(chosen))) report.warn(`${chosen ? `\`${chosen}\`` : 'The new Source'} has no Trust Level in trust.json, so it shows as Standard: add a line for it.`);

    report.section('Unread IPAs');
    report.line(`- Unread IPAs: ${unread} (download URLs in no published Source File)`);
    if (unread > SEED_ABOVE) report.line(`- Over ${SEED_ABOVE}: this feed needs a seed. The maintainer reads it locally (npm run seed) before merging.`);

    await checkIPAs(get, feed.entries.filter((entry) => included.has(entry)), report);
  } catch (error) {
    if (!(error instanceof NetworkError)) throw error;
    report.fail(`Network failure, so the check is not complete: ${shown(error.message)}`);
  }
  return report;
}

/** feeds.json of the base branch, for --changed. */
async function readBase(path) {
  try {
    return JSON.parse((await readFile(path, 'utf8')).replace(/^\uFEFF/, ''));
  } catch (error) {
    if (error.code === 'ENOENT') return {};
    throw new Error(`Could not read ${path}: ${error.message}`);
  }
}

const USAGE = 'Usage: npm run source:check -- <feed URL> [--slug <slug>]\n       npm run source:check -- --changed <feeds.json before the change>\n';

/**
 * The command. Prints the Markdown report through `write` and returns the exit code: 1 on any failure. The options
 * other than `argv` are for tests.
 */
export async function main(argv, {
  fetch = globalThis.fetch,
  clock = realClock,
  write = (text) => process.stdout.write(text),
  feedsPath = fileURLToPath(new URL('feeds.json', ROOT)),
  sourcesPath = fileURLToPath(new URL('sources.json', ROOT)),
  trustPath = fileURLToPath(new URL('trust.json', ROOT)),
  configOverrides = {},
} = {}) {
  try {
    const { values, positionals } = parseArgs({ args: argv, options: { slug: { type: 'string' }, changed: { type: 'string' } }, allowPositionals: true });
    if (positionals.length !== (values.changed === undefined ? 1 : 0)) {
      write(USAGE);
      return 1;
    }
    const config = await loadConfig(undefined, configOverrides);
    const sources = loadSources(JSON.parse(await readFile(sourcesPath, 'utf8')));
    const feeds = await loadFeeds(feedsPath, { sources, aggregateURL: config.aggregateURL });

    let asked = [{ url: positionals[0], slug: values.slug }];
    if (values.changed !== undefined) {
      const base = await readBase(values.changed);
      asked = feeds.filter((f) => (f.private ? 'private' : f.url) !== base[f.slug]);
      if (!asked.length) write('No feed line was added or changed.\n');
    }

    const trust = loadTrust(JSON.parse(await readFile(trustPath, 'utf8')));
    const shared = { get: createGet({ fetch, clock, config }), config, sources, feeds, trust };
    let failed = false;
    for (const { url, slug, private: hidden } of asked) {
      if (hidden) {
        write(`Skipped ${slug}: a private feed, which only the maintainer can check.\n`);
        continue;
      }
      const report = await checkFeed(url, slug, shared);
      failed ||= report.failed;
      write(report.text());
    }
    return failed ? 1 : 0;
  } catch (error) {
    write(`## source:check\n\n**Failed**\n\n- ${shown(error.message)}\n`);
    return 1;
  }
}

// Deciding each Entry's Source from its Download Origin (ADR-0001, spec "Sources").

export class SourcesError extends Error {}

export const KINDS = ['telegram', 'repository', 'website'];

/** Developer Sources are made by the build, not sources.json; their slugs start with this. */
export const DEVELOPER_PREFIX = 'github-';

/** The bucket for Entries whose Download Origin matches no Source. Its slug is reserved. */
export const UNCLASSIFIED = Object.freeze({
  slug: 'unclassified',
  name: 'Unclassified',
  kind: 'mixed',
  match: [],
});

/**
 * Returns the Download Origin key of a download URL:
 *   telegram:<handle>       fastsign.dev/d/<id>/<handle>/...
 *   github:<owner>/<repo>   github.com/<owner>/<repo>/...
 *   host:<host>             anything else
 * or null if the URL can't be parsed. Keys are lowercase.
 */
export function downloadOrigin(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  const host = parsed.hostname.toLowerCase();
  const parts = parsed.pathname.split('/').filter(Boolean);
  if (host === 'fastsign.dev' && parts[0] === 'd' && parts.length >= 4) {
    return `telegram:${parts[2].toLowerCase()}`;
  }
  if (host === 'github.com' && parts.length >= 2) {
    return `github:${parts[0].toLowerCase()}/${parts[1].toLowerCase()}`;
  }
  return `host:${host}`;
}

/** Turns one match rule from sources.json into a Download Origin key. */
function ruleKey(rule, slug) {
  const keys = Object.keys(rule ?? {});
  if (keys.length !== 1 || !['telegram', 'github', 'host'].includes(keys[0]) || typeof rule[keys[0]] !== 'string') {
    throw new SourcesError(`Source "${slug}": each match rule needs exactly one of "telegram", "github" or "host".`);
  }
  return `${keys[0]}:${rule[keys[0]].trim().toLowerCase()}`;
}

function isHttpsURL(value) {
  return typeof value === 'string' && URL.canParse(value) && new URL(value).protocol === 'https:';
}

const HTTPS_URL = [isHttpsURL, 'an https URL'];
const NAME = [(value) => typeof value === 'string' && value.trim() !== '', 'a non-empty name'];
/**
 * The forms of a Source's `iconFrom` (where its saved Source Icon came from), each with what its value must be.
 * Information only; the build never reads it.
 */
const ICON_FORMS = { catalog: HTTPS_URL, telegram: NAME, image: HTTPS_URL, github: NAME };

function checkIconFrom(iconFrom, slug) {
  const keys = Object.keys(iconFrom ?? {});
  const [form] = keys;
  if (keys.length !== 1 || !Object.hasOwn(ICON_FORMS, form)) {
    throw new SourcesError(`Source "${slug}": iconFrom needs exactly one of ${Object.keys(ICON_FORMS).map((f) => `"${f}"`).join(', ')}.`);
  }
  const [valid, expected] = ICON_FORMS[form];
  if (!valid(iconFrom[form])) throw new SourcesError(`Source "${slug}": iconFrom.${form} must be ${expected}.`);
}

/** Validates the parsed sources.json and indexes it by slug and by Download Origin. */
export function loadSources(file) {
  if (!file || !Array.isArray(file.sources)) throw new SourcesError('sources.json needs a "sources" list.');
  // Ignoring the old key would silently regroup the Variants it names.
  if ('variantOverrides' in file) throw new SourcesError('sources.json no longer takes "variantOverrides": move the list to variant-overrides.json.');
  const bySlug = new Map();
  const byOrigin = new Map();
  const byGithubOwner = new Map();
  for (const source of file.sources) {
    const slug = source?.slug;
    if (typeof slug !== 'string' || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) {
      throw new SourcesError(`Invalid slug ${JSON.stringify(slug)}: use lowercase letters, digits and single dashes.`);
    }
    if (slug === UNCLASSIFIED.slug) throw new SourcesError(`The slug "${slug}" is reserved.`);
    if (slug.startsWith(DEVELOPER_PREFIX)) throw new SourcesError(`The slug "${slug}" starts with "${DEVELOPER_PREFIX}", which is reserved for Developer Sources.`);
    if (bySlug.has(slug)) throw new SourcesError(`The slug "${slug}" is used twice.`);
    if (typeof source.name !== 'string' || source.name.trim() === '') {
      throw new SourcesError(`Source "${slug}" needs a name.`);
    }
    if (!KINDS.includes(source.kind)) {
      throw new SourcesError(`Source "${slug}" has kind ${JSON.stringify(source.kind)}; use one of ${KINDS.join(', ')}.`);
    }
    if (!Array.isArray(source.match) || source.match.length === 0) {
      throw new SourcesError(`Source "${slug}" needs at least one match rule.`);
    }
    for (const rule of source.match) {
      const key = ruleKey(rule, slug);
      const other = byOrigin.get(key);
      if (other) throw new SourcesError(`The rule ${key} matches both "${other.slug}" and "${slug}".`);
      byOrigin.set(key, source);
      if (key.startsWith('github:')) {
        // An owner whose repositories belong to exactly one Source; null when two Sources share the owner.
        const owner = key.slice('github:'.length).split('/')[0];
        byGithubOwner.set(owner, byGithubOwner.has(owner) && byGithubOwner.get(owner) !== source ? null : source);
      }
    }
    if (source.iconFrom !== undefined) checkIconFrom(source.iconFrom, slug);
    bySlug.set(slug, source);
  }
  bySlug.set(UNCLASSIFIED.slug, UNCLASSIFIED);
  return { bySlug, byOrigin, byGithubOwner };
}

/** The slug of the Developer Source for a GitHub owner, or null if nothing usable is left. */
export function developerSlug(owner) {
  const part = String(owner ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return part ? `${DEVELOPER_PREFIX}${part}` : null;
}

/** The GitHub owner of a github.com download link, in the link's own case, or null. */
function githubOwner(url) {
  try {
    const parsed = new URL(url);
    const parts = parsed.pathname.split('/').filter(Boolean);
    return parsed.hostname.toLowerCase() === 'github.com' && parts.length >= 2 ? parts[0] : null;
  } catch {
    return null;
  }
}

/** The most common developerName among a Developer Source's Entries; ties go to the one seen first. */
function commonName(names) {
  const counts = new Map();
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
  let best = null;
  for (const [name, n] of counts) if (best === null || n > counts.get(best)) best = name;
  return best;
}

/**
 * Groups Entries by Source slug (spec "Sources"):
 * 1. a match rule in sources.json wins;
 * 2. otherwise a link to an app's own GitHub releases goes to the Developer Source of that GitHub owner,
 *    made here and named after the owner's most common developerName;
 * 3. otherwise the Source of the feed that first listed it, if `sourceSlugOf(entry)` is in `feedSlugs`; a slug no
 *    longer there is counted in `unknownFeeds`;
 * 4. anything else goes to Unclassified, and its Download Origin is counted in `unknownOrigins`
 *    (origin "invalid" for unreadable links).
 * `knownDevelopers` lists Developer Sources from earlier runs ({ slug, name }); they are kept, even without Entries,
 * so a published Source File never vanishes. Returns { bySlug, unknownOrigins, unknownFeeds, developers }, where `developers` maps
 * slug to Source record.
 */
export function classifyEntries(entries, sources, { knownDevelopers = [], sourceSlugOf = () => undefined, feedSlugs = new Set() } = {}) {
  const bySlug = new Map();
  const unknownOrigins = new Map();
  const unknownFeeds = new Map();
  const owners = new Map();
  for (const entry of entries) {
    const url = entry.downloadURL ?? entry.versions?.[0]?.downloadURL;
    const origin = downloadOrigin(url);
    const source = origin ? sources.byOrigin.get(origin) : undefined;
    let slug = source?.slug;
    if (!slug && origin?.startsWith('github:')) slug = sources.byGithubOwner?.get(origin.slice('github:'.length).split('/')[0])?.slug;
    if (!slug && origin?.startsWith('github:')) {
      const owner = githubOwner(url);
      slug = developerSlug(owner);
      if (slug) {
        if (!owners.has(slug)) owners.set(slug, { owner, names: [] });
        const name = typeof entry.developerName === 'string' ? entry.developerName.trim() : '';
        if (name) owners.get(slug).names.push(name);
      }
    }
    if (!slug) {
      const listedBy = sourceSlugOf(entry);
      if (feedSlugs.has(listedBy)) slug = listedBy;
      else if (listedBy) unknownFeeds.set(listedBy, (unknownFeeds.get(listedBy) ?? 0) + 1);
    }
    if (!slug) {
      slug = UNCLASSIFIED.slug;
      unknownOrigins.set(origin ?? 'invalid', (unknownOrigins.get(origin ?? 'invalid') ?? 0) + 1);
    }
    if (!bySlug.has(slug)) bySlug.set(slug, []);
    bySlug.get(slug).push(entry);
  }
  const developers = new Map();
  for (const known of knownDevelopers) {
    if (typeof known?.slug !== 'string' || !known.slug.startsWith(DEVELOPER_PREFIX)) continue;
    const owner = known.slug.slice(DEVELOPER_PREFIX.length);
    developers.set(known.slug, developerSource(known.slug, known.owner ?? owner, known.name || owner));
  }
  for (const [slug, { owner, names }] of owners) {
    // A developerName unlike the owner may name the original app's maker ("ByteDance" on a TikTok tweak), so the
    // owner who really publishes the build is added: "ByteDance (raulsaeed)", "osy (utmapp)".
    const name = commonName(names);
    developers.set(slug, developerSource(slug, owner, !name ? owner : resembles(name, owner) ? name : withOwner(name, owner)));
  }
  // Two owners can still share a name; a Store would then show two Sources with one name, so both get their owner.
  const seen = new Map();
  for (const dev of developers.values()) seen.set(fold(dev.name), (seen.get(fold(dev.name)) ?? 0) + 1);
  for (const dev of developers.values()) if (seen.get(fold(dev.name)) > 1) dev.name = withOwner(dev.name, dev.owner);
  return { bySlug, unknownOrigins, unknownFeeds, developers };
}

/** Lowercase letters and digits only, accents removed, for comparing names. */
function fold(value) {
  return String(value ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
}

/** Whether a developerName looks like its GitHub owner: one holds the first four characters of the other. */
function resembles(name, owner) {
  const a = fold(name);
  const b = fold(owner);
  return Boolean(a && b) && (a.includes(b.slice(0, 4)) || b.includes(a.slice(0, 4)));
}

/** "name (owner)", unless the name already holds the owner (for example a name kept from an earlier run). */
function withOwner(name, owner) {
  return fold(name).includes(fold(owner)) ? name : `${name} (${owner})`;
}

function developerSource(slug, owner, name) {
  return {
    slug,
    name,
    kind: 'developer',
    match: [],
    owner,
    website: `https://github.com/${owner}`,
  };
}

/**
 * The Sources that feeds.json names and sources.json does not, by slug. `feeds` is what loadFeeds returns, `results`
 * are the Collectors' (their `meta` gives the name and website), and `previousNames` maps slug to the name published
 * before, kept when a feed gives none. A private feed's URL is not on the record.
 */
export function feedSources(feeds, sources, { results = [], previousNames = new Map(), previousWebsites = new Map() } = {}) {
  const metas = new Map(results.map((result) => [result.input, result.meta]));
  const records = new Map();
  for (const { slug, url } of feeds) {
    if (sources.bySlug.has(slug)) continue;
    const meta = metas.get(`feed:${slug}`);
    const name = typeof meta?.name === 'string' ? meta.name.replace(/\s+/g, ' ').trim() : '';
    const listed = meta ? meta.website : previousWebsites.get(slug);
    const website = typeof listed === 'string' && /^https?:/i.test(listed) ? listed : null;
    records.set(slug, {
      slug,
      name: name || previousNames.get(slug) || slug,
      kind: 'repository',
      match: [],
      ...(website && { website }),
      ...(url && { iconFrom: { catalog: url } }),
    });
  }
  return records;
}

/**
 * Every Source to write, in the order of index.json: the named ones (sources.json's and feeds') by slug, then
 * Developer Sources by name, then Unclassified.
 */
export function orderedSources(sources, developers, fed = new Map()) {
  const named = [...sources.bySlug.values(), ...fed.values()].filter((s) => s.slug !== UNCLASSIFIED.slug).sort((a, b) => (a.slug < b.slug ? -1 : 1));
  const devs = [...developers.values()].sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }) || a.slug.localeCompare(b.slug));
  return [...named, ...devs, UNCLASSIFIED];
}

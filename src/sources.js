// Deciding each Entry's Source from its Download Origin (ADR-0001, spec "Sources").

export class SourcesError extends Error {}

export const KINDS = ['telegram', 'repository', 'website'];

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

/** Validates the parsed sources.json and indexes it by slug and by Download Origin. */
export function loadSources(file) {
  if (!file || !Array.isArray(file.sources)) throw new SourcesError('sources.json needs a "sources" list.');
  const bySlug = new Map();
  const byOrigin = new Map();
  for (const source of file.sources) {
    const slug = source?.slug;
    if (typeof slug !== 'string' || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) {
      throw new SourcesError(`Invalid slug ${JSON.stringify(slug)}: use lowercase letters, digits and single dashes.`);
    }
    if (slug === UNCLASSIFIED.slug) throw new SourcesError(`The slug "${slug}" is reserved.`);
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
    }
    bySlug.set(slug, source);
  }
  bySlug.set(UNCLASSIFIED.slug, UNCLASSIFIED);
  return { bySlug, byOrigin, variantOverrides: file.variantOverrides ?? [] };
}

/**
 * Groups Entries by Source slug. Entries matching no rule go to Unclassified, and their
 * Download Origins are counted in `unknownOrigins` (origin "invalid" for unreadable links).
 */
export function classifyEntries(entries, sources) {
  const bySlug = new Map();
  const unknownOrigins = new Map();
  for (const entry of entries) {
    const origin = downloadOrigin(entry.downloadURL ?? entry.versions?.[0]?.downloadURL);
    const source = origin ? sources.byOrigin.get(origin) : undefined;
    const slug = source ? source.slug : UNCLASSIFIED.slug;
    if (!source) unknownOrigins.set(origin ?? 'invalid', (unknownOrigins.get(origin ?? 'invalid') ?? 0) + 1);
    if (!bySlug.has(slug)) bySlug.set(slug, []);
    bySlug.get(slug).push(entry);
  }
  return { bySlug, unknownOrigins };
}

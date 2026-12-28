// Filtering, sorting and the URL hash of the index page. Pure: the build and the browser both load this file.

export const KIND_LABELS = { telegram: 'Telegram', repository: 'Repository', website: 'Website', developer: 'Developer', mixed: 'Mixed' };
/** The Trust Levels, best first. One with a label gets a badge. Standard is what an unlisted Source gets, Verified an unlisted Developer Source. */
export const TRUST_LEVELS = {
  verified: { label: 'Verified', icon: 'badge-check' },
  trusted: { label: 'Trusted', icon: 'shield-check' },
  standard: {},
  unverified: { label: 'Unverified', icon: 'shield-question-mark' },
  caution: { label: 'Caution', icon: 'triangle-alert' },
};
const trustRank = (level) => Object.keys(TRUST_LEVELS).indexOf(Object.hasOwn(TRUST_LEVELS, level) ? level : 'standard');
/** Verified or Trusted: what the "trusted only" filter keeps. */
const recommended = (level) => level === 'verified' || level === 'trusted';

/**
 * The sortable columns in table order: the header, the value in a Source, the direction the first click gives, and
 * whether it holds a number.
 */
export const COLUMNS = {
  name: { label: 'Source', of: (s) => s.name, first: 'asc' },
  trust: { label: 'Trust', of: (s) => trustRank(s.trust), first: 'asc' },
  kind: { label: 'Type', of: (s) => KIND_LABELS[s.kind] ?? s.kind, first: 'asc' },
  apps: { label: 'Apps', of: (s) => s.apps, first: 'desc', numeric: true },
  entries: { label: 'Versions', of: (s) => s.entries, first: 'desc', numeric: true },
  unverified: { label: 'Unverified', of: (s) => s.unverified, first: 'desc', numeric: true },
  url: { label: 'Source URL', of: (s) => s.url, first: 'asc' },
};

/** The default order: no column sorted. */
export const NO_SORT = Object.freeze({ sort: null, dir: null });

export const DEFAULT_STATE = Object.freeze({ q: '', types: Object.freeze([]), trusted: false, verified: false, apps: 0, versions: 0, ...NO_SORT });

const compare = (a, b) => (typeof a === 'string' ? a.localeCompare(b, 'en', { sensitivity: 'base' }) : a - b);
const unclassifiedLast = (a, b) => (a.slug === 'unclassified') - (b.slug === 'unclassified');
const defaultOrder = (a, b) => trustRank(a.trust) - trustRank(b.trust) || b.apps - a.apps || compare(a.name, b.name);

/** A sorted copy. Unclassified is always last; ties keep the default order. */
export function sortSources(sources, { sort, dir }) {
  const column = COLUMNS[sort];
  const sign = dir === 'desc' ? -1 : 1;
  return [...sources].sort((a, b) => unclassifiedLast(a, b) || (column ? sign * compare(column.of(a), column.of(b)) : 0) || defaultOrder(a, b));
}

/** The sort after a click on a column header: the column's first direction, the other one, then the default order. */
export function nextSort({ sort, dir }, column) {
  const { first } = COLUMNS[column];
  if (sort !== column) return { sort: column, dir: first };
  if (dir === first) return { sort: column, dir: first === 'asc' ? 'desc' : 'asc' };
  return NO_SORT;
}

export function matches(source, state) {
  const q = state.q.trim().toLowerCase();
  const url = source.url.toLowerCase();
  // Every URL starts the same, so a plain word is looked for in the file name only; with a "/" it is a URL.
  const address = q.includes('/') ? url : url.slice(url.lastIndexOf('/') + 1);
  return (!state.types.length || state.types.includes(source.kind))
    && (!state.trusted || recommended(source.trust))
    && (!state.verified || source.unverified === 0)
    && source.apps >= state.apps
    && source.entries >= state.versions
    && (!q || source.name.toLowerCase().includes(q) || address.includes(q));
}

export function unverifiedTone(count, highest) {
  if (!count) return 'green';
  return count >= highest ? 'red' : 'amber';
}

/** "#…" for a state, or "" for the default one. */
export function toHash(state) {
  const params = new URLSearchParams();
  if (state.q) params.set('q', state.q);
  if (state.types.length) params.set('type', state.types.join(','));
  if (state.trusted) params.set('trusted', '1');
  if (state.verified) params.set('verified', '1');
  if (state.apps) params.set('apps', state.apps);
  if (state.versions) params.set('versions', state.versions);
  if (state.sort) {
    params.set('sort', state.sort);
    params.set('dir', state.dir);
  }
  const text = params.toString();
  return text ? `#${text}` : '';
}

export const wholeNumber = (value) => Math.max(0, Math.trunc(Number(value)) || 0);

/** The state a hash describes; anything it gets wrong is left at its default (anyone can write a link). */
export function fromHash(hash) {
  const params = new URLSearchParams(String(hash).replace(/^#/, ''));
  const sort = Object.hasOwn(COLUMNS, params.get('sort') ?? '') ? params.get('sort') : null;
  const dir = ['asc', 'desc'].includes(params.get('dir')) ? params.get('dir') : null;
  return {
    q: params.get('q') ?? '',
    types: (params.get('type') ?? '').split(',').filter((kind) => Object.hasOwn(KIND_LABELS, kind)),
    trusted: params.get('trusted') === '1',
    verified: params.get('verified') === '1',
    apps: wholeNumber(params.get('apps')),
    versions: wholeNumber(params.get('versions')),
    sort: dir ? sort : null,
    dir: sort ? dir : null,
  };
}

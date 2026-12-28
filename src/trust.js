// Trust Levels: the maintainer's rating per Source, from trust.json. An unrated Developer Source is Verified (the
// developer's own releases); any other unrated Source is Standard. Never worked out from what a Source publishes.
import { TRUST_LEVELS } from './page/logic.js';

export class TrustError extends Error {}

const LEVELS = Object.keys(TRUST_LEVELS);
/** What an unrated Developer Source gets. */
export const DEVELOPER_DEFAULT = Object.freeze({ trust: 'verified', trustReason: "The developer's own GitHub releases.", cautionReason: null });
const STANDARD = Object.freeze({ trust: 'standard', trustReason: null, cautionReason: null });

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/** Validates the parsed trust.json: { "<slug>": { "level": ..., "reason": ... } }. Any level may give a one-line reason; Caution must. */
export function loadTrust(file) {
  if (!isObject(file)) throw new TrustError('trust.json needs one object keyed by slug.');
  const bySlug = new Map();
  for (const [slug, record] of Object.entries(file)) {
    if (!isObject(record) || !LEVELS.includes(record.level)) {
      throw new TrustError(`trust.json: "${slug}" has level ${JSON.stringify(record?.level)}; use one of ${LEVELS.join(', ')}.`);
    }
    const { level, reason } = record;
    const oneLine = typeof reason === 'string' && reason.trim() !== '' && !/[\r\n]/.test(reason.trim());
    if (level === 'caution' && !oneLine) throw new TrustError(`trust.json: "${slug}" is caution, so it needs a one-line reason.`);
    if (reason !== undefined && !oneLine) throw new TrustError(`trust.json: "${slug}" has a reason that is not one line of text.`);
    const why = oneLine ? reason.trim() : null;
    bySlug.set(slug, { trust: level, trustReason: why, cautionReason: level === 'caution' ? why : null });
  }
  return {
    /** The Trust Level of the Source `slug` of `kind`: its trust.json line, else the default for its kind. */
    of: (slug, kind) => ({ ...(bySlug.get(slug) ?? (kind === 'developer' ? DEVELOPER_DEFAULT : STANDARD)) }),
    /** Whether trust.json rates `slug`. */
    rated: (slug) => bySlug.has(slug),
    /** Listed slugs that are none of `known`, sorted. */
    unknownSlugs(known) {
      const have = new Set(known);
      return [...bySlug.keys()].filter((slug) => !have.has(slug)).sort();
    },
  };
}

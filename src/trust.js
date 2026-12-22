// Trust Levels: the maintainer's hand-given rating per Source, from trust.json (never worked out from data).
import { TRUST_LEVELS } from './page/logic.js';

export class TrustError extends Error {}

const LEVELS = Object.keys(TRUST_LEVELS);
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/** Validates the parsed trust.json: { "<slug>": { "level": ..., "reason": ... } }. A reason goes with Caution only. */
export function loadTrust(file) {
  if (!isObject(file)) throw new TrustError('trust.json needs one object keyed by slug.');
  const bySlug = new Map();
  for (const [slug, record] of Object.entries(file)) {
    if (!isObject(record) || !LEVELS.includes(record.level)) {
      throw new TrustError(`trust.json: "${slug}" has level ${JSON.stringify(record?.level)}; use one of ${LEVELS.join(', ')}.`);
    }
    const { level, reason } = record;
    if (level === 'caution' && (typeof reason !== 'string' || !reason.trim() || /[\r\n]/.test(reason.trim()))) {
      throw new TrustError(`trust.json: "${slug}" is caution, so it needs a one-line reason.`);
    }
    if (level !== 'caution' && reason !== undefined) throw new TrustError(`trust.json: "${slug}" has a reason, which only caution takes.`);
    bySlug.set(slug, { trust: level, cautionReason: level === 'caution' ? reason.trim() : null });
  }
  return {
    of: (slug) => ({ ...(bySlug.get(slug) ?? { trust: 'standard', cautionReason: null }) }),
    /** Listed slugs that are none of `known`, sorted. */
    unknownSlugs(known) {
      const have = new Set(known);
      return [...bySlug.keys()].filter((slug) => !have.has(slug)).sort();
    },
  };
}

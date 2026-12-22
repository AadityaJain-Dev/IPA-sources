// Small text helpers shared by Source slugs and Variant IDs.

/**
 * Turns any text into a lowercase slug of a-z, 0-9 and single dashes.
 * Accents are stripped ("Lãng Khách" -> "lang-khach"). Returns '' when nothing usable is left.
 */
export function slugify(text, { maxLength = 64 } = {}) {
  const slug = String(text ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug.slice(0, maxLength).replace(/-+$/g, '');
}

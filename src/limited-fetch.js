// A GET with limits, for downloads that are untrusted: the caller says which redirects may be followed, how many
// of them, and how big the body may be.

/** Statuses with which a host asks to be left alone: no more requests to it in this run. */
export const SLOW_DOWN = [403, 429, 503];

/** The body, or null when it is bigger than `maxBytes`. */
async function readLimited(response, maxBytes) {
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body ?? []) {
    size += chunk.length;
    if (size > maxBytes) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/**
 * Follows at most `maxHops` redirects, each one only if `follow(url)` is true. `follow` and `before(url)`, awaited
 * before every request, may throw to stop. Returns { response, url, data }: the last response and the address it
 * came from (a redirect that was not followed comes back as it is), and its body, which is null when the response
 * is not ok or the body is bigger than `maxBytes`.
 */
export async function limitedFetch(address, { fetch, headers, signal, follow, maxHops, maxBytes, before = () => {} }) {
  let url = new URL(address);
  for (let hop = 0; ; hop += 1) {
    await before(url);
    const response = await fetch(url.href, { headers, signal: signal(), redirect: 'manual' });
    const location = response.status >= 300 && response.status < 400 ? response.headers.get('location') : null;
    const next = location && new URL(location, url);
    if (next && follow(next) && hop < maxHops) {
      await response.body?.cancel();
      url = next;
      continue;
    }
    if (!response.ok) {
      await response.body?.cancel();
      return { response, url, data: null };
    }
    return { response, url, data: await readLimited(response, maxBytes) };
  }
}

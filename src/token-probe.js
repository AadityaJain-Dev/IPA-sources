// Watches the `<token>` in fastsign.dev/d/<token>/<handle>/<file> links (see docs/design.md, Workflow).
// Pure and fetch-injected: no files, no clock of its own.
const DEFAULT_TIMEOUT_MS = 30_000;
const MAX_BYTES = 64 * 1024;

/** Run `work(signal)` with a signal that aborts after `ms`. A ref'd timer, so a hung request cannot let the process exit silently. */
async function withTimeout(ms, work) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error(`Timed out after ${ms} ms`)), ms);
  try { return await work(controller.signal); } finally { clearTimeout(timer); }
}

const TOKEN_URL = /https?:\/\/fastsign\.dev\/d\/([^/"\s]+)\/[^"\s]*(?=")/;

/** Stream `url`, return the first fastsign.dev download token and that file's full URL. Never reads past 64 KB. Both requests time out after `timeoutMs` (default 30 s). */
export function readCurrentToken({ fetch, url, userAgent, timeoutMs = DEFAULT_TIMEOUT_MS }) {
  return withTimeout(timeoutMs, (signal) => readToken({ fetch, url, userAgent, signal }));
}

async function readToken({ fetch, url, userAgent, signal }) {
  const response = await fetch(url, { headers: userAgent ? { 'user-agent': userAgent } : {}, signal });
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    throw new Error(`Reading ${url} failed: HTTP ${response.status}`);
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let bytes = 0;
  try {
    while (bytes < MAX_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.length;
      text += decoder.decode(value, { stream: true });
      const match = TOKEN_URL.exec(text);
      if (match) return { token: match[1], sampleURL: match[0] };
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  throw new Error(`No fastsign.dev/d/<token>/ link in the first ${MAX_BYTES} bytes of ${url}`);
}

/** GET one byte of the same file under the previous token. Never downloads more than that. */
export async function checkOldToken({ fetch, sampleURL, previousToken, userAgent, timeoutMs = DEFAULT_TIMEOUT_MS }) {
  const oldURL = sampleURL.replace(/\/d\/[^/]+\//, `/d/${previousToken}/`);
  const headers = { range: 'bytes=0-0' };
  if (userAgent) headers['user-agent'] = userAgent;
  try {
    return await withTimeout(timeoutMs, async (signal) => {
      const response = await fetch(oldURL, { method: 'GET', headers, signal });
      await response.body?.cancel().catch(() => {});
      return { status: response.status, honouredRange: response.status === 206 };
    });
  } catch (error) {
    return { status: null, error: error.message ?? String(error) };
  }
}

/** The log line for a token change, or null when the token is the same as the last logged one. */
export function nextLogEntry(lastEntry, current, oldCheck, now) {
  if (lastEntry && lastEntry.token === current.token) return null;
  const seenAt = new Date(now).toISOString();
  const previousSeenAt = lastEntry?.seenAt ?? null;
  return {
    seenAt,
    token: current.token,
    previousToken: lastEntry?.token ?? null,
    previousSeenAt,
    intervalMinutes: previousSeenAt ? Math.round((now - Date.parse(previousSeenAt)) / 60000) : null,
    oldToken: oldCheck ? { status: oldCheck.status, honouredRange: oldCheck.honouredRange ?? false } : null,
  };
}

// Developer Source avatars (spec "Source icons"): copies of GitHub owners' pictures, cached in the state folder.
// The downloads are untrusted: only the bytes of a PNG or JPEG of a sensible size are kept, and nothing decodes them.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const AVATARS_DIR = 'avatars';
const MANIFEST = 'avatars.json';
const REFRESH_AFTER_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_BYTES = 1024 * 1024;
const MIN_SIDE = 16;
const MAX_SIDE = 1024;
const TIMEOUT_MS = 15_000;
const MAX_REDIRECTS = 3;
const SLOW_DOWN = [403, 429, 503];
/** After this many requests in a row with no usable answer, the rest wait for the next run. */
const MAX_FAILURES_IN_A_ROW = 5;

const PNG_START = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'); // signature, then the IHDR chunk's length and name
const PNG_END = Buffer.from('0000000049454e44ae426082', 'hex'); // the IEND chunk

const sensible = (width, height) => [width, height].every((side) => side >= MIN_SIDE && side <= MAX_SIDE);

/** The width and height in a JPEG's frame header, with the header's offset; null when there is none. */
function jpegFrame(data) {
  let at = 2;
  while (at + 9 <= data.length && data[at] === 0xff) {
    const marker = data[at + 1];
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { at, height: data.readUInt16BE(at + 5), width: data.readUInt16BE(at + 7) };
    }
    at += 2 + data.readUInt16BE(at + 2);
  }
  return null;
}

/** 'png' or 'jpg' for a whole picture of a sensible size, otherwise null. */
function pictureType(data) {
  if (data.length >= 45 && data.subarray(0, 16).equals(PNG_START) && data.subarray(-12).equals(PNG_END)) {
    return sensible(data.readUInt32BE(16), data.readUInt32BE(20)) ? 'png' : null;
  }
  if (data[0] === 0xff && data[1] === 0xd8) {
    const frame = jpegFrame(data);
    const whole = frame && data.lastIndexOf(Buffer.from([0xff, 0xd9])) > frame.at;
    return whole && sensible(frame.width, frame.height) ? 'jpg' : null;
  }
  return null;
}

const onGitHub = ({ protocol, hostname }) => protocol === 'https:' && (hostname === 'github.com' || hostname.endsWith('.githubusercontent.com'));

/** A GET that follows redirects to GitHub's own hosts only; any other redirect is returned as it came. */
async function fetchFromGitHub(address, { fetch, headers, signal }) {
  let url = new URL(address);
  for (let hop = 0; ; hop += 1) {
    const response = await fetch(url.href, { headers, signal, redirect: 'manual' });
    const location = response.status >= 300 && response.status < 400 ? response.headers.get('location') : null;
    const next = location && new URL(location, url);
    if (!next || !onGitHub(next) || hop === MAX_REDIRECTS) return response;
    await response.body?.cancel();
    url = next;
  }
}

/** The response body, or null when it is bigger than an avatar should be. */
async function readLimited(response) {
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body ?? []) {
    size += chunk.length;
    if (size > MAX_BYTES) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** slug → { file, fetchedAt }. A missing or broken manifest is an empty cache. */
function loadManifest(path) {
  try {
    return new Map(Object.entries(JSON.parse(readFileSync(path, 'utf8'))));
  } catch {
    return new Map();
  }
}

/**
 * Downloads the avatar of each Developer Source that has no copy in `dir` from the last week, one at a time.
 * A failed download keeps the older copy and is tried again next run. Returns a map of slug to the cached file's path.
 */
export async function refreshAvatars(developers, { dir, fetch, userAgent, delayMs, clock, now, stopSignal, log }) {
  mkdirSync(dir, { recursive: true });
  const manifestPath = join(dir, MANIFEST);
  const manifest = loadManifest(manifestPath);
  const time = now();
  const files = new Map();
  let failures = 0;
  let gaveUp = false;
  let asked = false;
  for (const { slug, owner } of developers) {
    const entry = manifest.get(slug);
    const cached = entry?.file && existsSync(join(dir, entry.file)) ? join(dir, entry.file) : null;
    if (cached) files.set(slug, cached);
    if (cached && time - Date.parse(entry.fetchedAt) < REFRESH_AFTER_MS) continue;
    if (gaveUp || stopSignal?.aborted) continue;
    if (asked) await clock.sleep(delayMs);
    asked = true;
    try {
      const response = await fetchFromGitHub(`https://github.com/${encodeURIComponent(owner)}.png?size=256`, {
        fetch,
        headers: { 'user-agent': userAgent },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok) {
        await response.body?.cancel();
        failures = response.status >= 500 ? failures + 1 : 0;
        gaveUp = SLOW_DOWN.includes(response.status);
      } else {
        const data = await readLimited(response);
        const type = data && pictureType(data);
        failures = 0;
        if (type) {
          const file = `${slug}.${type}`;
          if (entry?.file && entry.file !== file) rmSync(join(dir, entry.file), { force: true });
          writeFileSync(join(dir, file), data);
          manifest.set(slug, { file, fetchedAt: time.toISOString() });
          files.set(slug, join(dir, file));
        }
      }
    } catch {
      failures += 1;
    }
    gaveUp ||= failures >= MAX_FAILURES_IN_A_ROW;
    if (gaveUp) log('Developer Source avatars: github.com is not serving them now; the rest wait for the next run.');
  }
  writeFileSync(manifestPath, `${JSON.stringify(Object.fromEntries([...manifest].sort(([a], [b]) => a.localeCompare(b))), null, 2)}\n`);
  return files;
}

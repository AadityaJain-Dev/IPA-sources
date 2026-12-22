// Developer Source avatars (spec "Source icons"): copies of GitHub owners' pictures, cached in the state folder.
// The downloads are untrusted: only the bytes of a PNG or JPEG of a sensible size are kept, and nothing decodes them.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { limitedFetch, SLOW_DOWN } from './limited-fetch.js';

export const AVATARS_DIR = 'avatars';
const MANIFEST = 'avatars.json';
const REFRESH_AFTER_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_BYTES = 1024 * 1024;
const MIN_SIDE = 16;
const MAX_SIDE = 1024;
const TIMEOUT_MS = 15_000;
const MAX_REDIRECTS = 3;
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

/** Where an owner's avatar is. */
export const avatarURL = (owner) => `https://github.com/${encodeURIComponent(owner)}.png?size=256`;

/** 'png' or 'jpg' from the first bytes of a file, otherwise null. It says nothing about the rest. */
export function signatureOf(data) {
  if (data.subarray(0, 4).equals(PNG_START.subarray(0, 4))) return 'png';
  return data[0] === 0xff && data[1] === 0xd8 ? 'jpg' : null;
}

/** 'png' or 'jpg' for a whole picture of a sensible size, otherwise null. */
function pictureType(data) {
  const signature = signatureOf(data);
  if (signature === 'png' && data.length >= 45 && data.subarray(0, 16).equals(PNG_START) && data.subarray(-12).equals(PNG_END)) {
    return sensible(data.readUInt32BE(16), data.readUInt32BE(20)) ? 'png' : null;
  }
  if (signature === 'jpg') {
    const frame = jpegFrame(data);
    const whole = frame && data.lastIndexOf(Buffer.from([0xff, 0xd9])) > frame.at;
    return whole && sensible(frame.width, frame.height) ? 'jpg' : null;
  }
  return null;
}

const onGitHub = ({ protocol, hostname }) => protocol === 'https:' && (hostname === 'github.com' || hostname.endsWith('.githubusercontent.com'));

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
      const signal = AbortSignal.timeout(TIMEOUT_MS); // one time limit for all the hops
      const { response, data } = await limitedFetch(avatarURL(owner), {
        fetch,
        headers: { 'user-agent': userAgent },
        signal: () => signal,
        follow: onGitHub,
        maxHops: MAX_REDIRECTS,
        maxBytes: MAX_BYTES,
      });
      if (!response.ok) {
        failures = response.status >= 500 ? failures + 1 : 0;
        gaveUp = SLOW_DOWN.includes(response.status);
      } else {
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

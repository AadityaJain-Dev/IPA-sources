// Reads one IPA's facts over HTTP with range requests: size, file list, Info.plist (spec "IPA inspection").
// The IPA is untrusted: it is only parsed, and every read is capped in size.
import { findCentralDirectory, parseCentralDirectoryLenient, findLocalHeader, localFileRange, readLocalFile, TAIL_BYTES, ZipNeedMoreError } from './zip.js';

const LOCAL_HEADER = 0x04034b50;
const COMPRESSION_NAMES = { 12: 'bzip2', 14: 'LZMA', 93: 'Zstandard', 95: 'XZ', 98: 'PPMd' };

/** Is there a local header for `name` at the start of `buffer`? (A header for another file does not count.) */
function isHeaderFor(buffer, name) {
  if (buffer.readUInt32LE(0) !== LOCAL_HEADER) return false;
  const length = buffer.readUInt16LE(26);
  return buffer.subarray(30, 30 + length).toString('utf8') === name;
}
import { parsePlist } from './plist.js';
import { describeFileList, infoPlistFacts } from './ipa-contents.js';

/** The host is struggling (rate limit, block, outage, timeout): back off the host, do not blame the file. */
export class HostTroubleError extends Error {
  constructor(message, { retryAfterMs = null, status = null } = {}) {
    super(message);
    this.retryAfterMs = retryAfterMs;
    this.status = status;
  }
}

/** No HTTP answer at all (DNS, refused, reset). Many of these across hosts means the internet is down. */
export class ConnectionError extends HostTroubleError {}

/** This file cannot be read (404, not a zip, no Info.plist…). Recorded as failed and retried days later. */
export class FileError extends Error {}

const MAX_CENTRAL_DIRECTORY = 64 * 1024 * 1024;
const MAX_INFO_PLIST = 8 * 1024 * 1024;
/** Hosts that ignore range requests are read in full only up to this size. */
export const WHOLE_FILE_LIMIT = 100_000_000;
const HOST_TROUBLE_STATUSES = new Set([403, 408, 425, 429, 500, 502, 503, 504, 520, 521, 522, 523, 524]);

/** Parses Retry-After (seconds or an HTTP date) into milliseconds from `now`. */
export function parseRetryAfter(value, now = Date.now()) {
  if (!value) return null;
  if (/^\d+$/.test(value.trim())) return Number(value.trim()) * 1000;
  const date = Date.parse(value);
  return Number.isNaN(date) ? null : Math.max(0, date - now);
}

function classifyStatus(response, what, now) {
  const { status } = response;
  if (HOST_TROUBLE_STATUSES.has(status)) {
    throw new HostTroubleError(`${what}: HTTP ${status}`, {
      status,
      retryAfterMs: parseRetryAfter(response.headers.get('retry-after'), now),
    });
  }
  throw new FileError(`${what}: HTTP ${status}`);
}

/** Reads a response body, refusing more than `limit` bytes. */
async function readLimited(response, limit, what) {
  if (!response.body) return Buffer.alloc(0);
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > limit) {
      await reader.cancel().catch(() => {});
      throw new FileError(`${what}: the server sent more than the ${limit} bytes asked for (range not honoured).`);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk.buffer, chunk.byteOffset, chunk.length)));
}

function isTimeout(error) {
  return error?.name === 'TimeoutError' || error?.name === 'AbortError' || error?.cause?.name === 'TimeoutError';
}

/**
 * Makes a reader bound to one fetch implementation and its settings.
 * `signal` aborts everything (hard stop); each request also has its own timeout.
 */
export function createIpaReader({ fetch = globalThis.fetch, userAgent, timeoutMs = 60000, now = () => Date.now(), signal } = {}) {
  async function request(url, { method = 'GET', range, what }) {
    const headers = { 'user-agent': userAgent ?? 'ipa-sources-bot', 'accept-encoding': 'identity' };
    if (range) headers.range = `bytes=${range.start}-${range.end}`;
    const signals = [AbortSignal.timeout(timeoutMs)];
    if (signal) signals.push(signal);
    try {
      return await fetch(url, { method, headers, redirect: 'follow', signal: AbortSignal.any(signals) });
    } catch (error) {
      if (signal?.aborted) throw error;
      if (isTimeout(error)) throw new HostTroubleError(`${what}: timed out after ${timeoutMs} ms`);
      throw new ConnectionError(`${what}: ${error?.cause?.code ?? error?.message ?? 'connection failed'}`);
    }
  }

  async function size(url, cache) {
    const head = await request(url, { method: 'HEAD', what: 'HEAD' });
    await head.body?.cancel().catch(() => {});
    const length = Number(head.headers.get('content-length'));
    if (head.ok && Number.isSafeInteger(length) && length > 0) return length;
    if (!head.ok && head.status !== 405 && head.status !== 501 && head.status !== 400) classifyStatus(head, 'HEAD', now());
    // Some hosts answer HEAD badly: ask for the first byte and read the total from Content-Range.
    const probe = await request(url, { range: { start: 0, end: 0 }, what: 'Size probe' });
    if (probe.status === 200) {
      // The host ignores ranges and is sending the whole file: keep it if it is small enough.
      const announced = Number(probe.headers.get('content-length'));
      if (Number.isSafeInteger(announced) && announced > WHOLE_FILE_LIMIT) {
        await probe.body?.cancel().catch(() => {});
        throw new FileError(`The host does not support range requests, and the file is over ${WHOLE_FILE_LIMIT / 1e6} MB.`);
      }
      cache.whole = await readLimited(probe, WHOLE_FILE_LIMIT, 'Whole file');
      return cache.whole.length;
    }
    await probe.body?.cancel().catch(() => {});
    if (probe.status !== 206) classifyStatus(probe, 'Size probe', now());
    const total = Number(probe.headers.get('content-range')?.split('/')[1]);
    if (!Number.isSafeInteger(total) || total <= 0) throw new FileError('The host did not report the file size.');
    return total;
  }

  /** Fetches bytes start..end. A host that ignores ranges is read whole once, if the file is small enough. */
  async function range(url, start, end, totalLength, what, cache) {
    if (cache.whole) return cache.whole.subarray(start, end + 1);
    const response = await request(url, { range: { start, end }, what });
    const length = end - start + 1;
    if (response.status === 200 && !(start === 0 && end === totalLength - 1)) {
      if (totalLength > WHOLE_FILE_LIMIT) {
        await response.body?.cancel().catch(() => {});
        throw new FileError(`The host does not support range requests, and the file is over ${WHOLE_FILE_LIMIT / 1e6} MB.`);
      }
      cache.whole = await readLimited(response, totalLength, what);
      if (cache.whole.length !== totalLength) throw new FileError(`${what}: got ${cache.whole.length} of ${totalLength} bytes.`);
      return cache.whole.subarray(start, end + 1);
    }
    if (response.status !== 206 && response.status !== 200) {
      await response.body?.cancel().catch(() => {});
      classifyStatus(response, what, now());
    }
    const body = await readLimited(response, length, what);
    if (body.length !== length) throw new FileError(`${what}: got ${body.length} of ${length} bytes.`);
    return body;
  }

  /** Returns the facts for one IPA URL, or throws HostTroubleError / ConnectionError / FileError. */
  return async function readIpa(url) {
    const cache = { whole: null };
    const totalLength = await size(url, cache);
    if (totalLength < 22) throw new FileError('Not a zip: the file is too small.');

    const tailStart = Math.max(0, totalLength - TAIL_BYTES);
    const tail = await range(url, tailStart, totalLength - 1, totalLength, 'Zip tail', cache);
    let directory;
    try {
      directory = findCentralDirectory(tail, totalLength);
    } catch (error) {
      throw new FileError(error.message);
    }
    if (directory.size > MAX_CENTRAL_DIRECTORY) throw new FileError('The zip file list is implausibly large.');

    const directoryBytes = directory.offset >= tailStart
      ? tail.subarray(directory.offset - tailStart, directory.offset - tailStart + directory.size)
      : await range(url, directory.offset, directory.offset + directory.size - 1, totalLength, 'Zip file list', cache);

    // Some patched IPAs record slightly wrong offsets. Read what can be read, and say so (`damaged`).
    const damage = [];
    let contents;
    try {
      const { entries, shift } = parseCentralDirectoryLenient(directoryBytes, directory.count);
      if (shift) damage.push(`its file list starts ${shift} bytes later than the archive says`);
      contents = describeFileList(entries);
    } catch (error) {
      throw new FileError(error.message);
    }
    const listFacts = { size: totalLength, extensions: contents.extensions, libraries: contents.libraries };
    const noPlist = { ...listFacts, bundleID: null, minOSVersion: null, deviceFamilies: null, version: null, buildVersion: null };
    const partial = (reason) => ({ ...noPlist, damaged: [...damage, reason].join('; ') });

    const entry = contents.infoPlist;
    if (entry.compressedSize > MAX_INFO_PLIST || entry.uncompressedSize > MAX_INFO_PLIST) {
      throw new FileError('Info.plist is implausibly large.');
    }
    // A compression this tool cannot unpack (LZMA in one TrollStore Source): keep the file list, mark it `unchecked`.
    if (entry.method !== 0 && entry.method !== 8) {
      const method = COMPRESSION_NAMES[entry.method] ?? `compression method ${entry.method}`;
      return { ...noPlist, unchecked: `Info.plist is packed with ${method}, which is not read here`, ...(damage.length ? { damaged: damage.join('; ') } : {}) };
    }

    let { start, end } = localFileRange(entry);
    end = Math.min(end, totalLength - 1);
    let local = await range(url, start, end, totalLength, 'Info.plist', cache);
    if (local.length >= 30 && !isHeaderFor(local, entry.name)) {
      // Not where the file list says: look inside the bytes already fetched, then give up on Info.plist.
      const found = findLocalHeader(local, entry.name);
      if (found === -1) return partial("Info.plist is not where the zip's file list says");
      damage.push(`Info.plist is ${found} bytes from where the file list says`);
      start += found;
      local = local.subarray(found);
    }
    let plistBytes;
    try {
      try {
        plistBytes = readLocalFile(local, entry, { maxBytes: MAX_INFO_PLIST });
      } catch (error) {
        if (!(error instanceof ZipNeedMoreError) || start + error.needed > totalLength) throw error;
        local = await range(url, start, start + error.needed - 1, totalLength, 'Info.plist', cache);
        plistBytes = readLocalFile(local, entry, { maxBytes: MAX_INFO_PLIST });
      }
      if (plistBytes.length > MAX_INFO_PLIST) throw new FileError('Info.plist is implausibly large.');
      const facts = infoPlistFacts(parsePlist(plistBytes));
      return { ...listFacts, ...facts, ...(damage.length ? { damaged: damage.join('; ') } : {}) };
    } catch (error) {
      if (error instanceof HostTroubleError || error instanceof FileError) throw error;
      throw new FileError(`Info.plist: ${error.message}`);
    }
  };
}

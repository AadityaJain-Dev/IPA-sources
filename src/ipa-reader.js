// Reads one IPA's facts over HTTP with range requests: size, date, file list, Info.plist (spec "IPA inspection").
// The IPA is untrusted: it is only parsed, and every read is capped in size.
import { findCentralDirectory, parseCentralDirectoryLenient, findLocalHeader, localFileRange, readLocalFile, inflateEntry, shownName, MAX_ENTRY_BYTES, TAIL_BYTES, ZipError, ZipNeedMoreError } from './zip.js';
import { parseAppStore, MAX_PLIST_BYTES } from './itunes-metadata.js';

const LOCAL_HEADER = 0x04034b50;
const COMPRESSION_NAMES = { 12: 'bzip2', 14: 'LZMA', 93: 'Zstandard', 95: 'XZ', 98: 'PPMd' };

/** Is there a local header for `name` at the start of `buffer`? (A header for another file does not count.) */
function isHeaderFor(buffer, name) {
  if (buffer.readUInt32LE(0) !== LOCAL_HEADER) return false;
  const length = buffer.readUInt16LE(26);
  const found = buffer.subarray(30, 30 + length);
  // macOS zips hold UTF-8 names without the UTF-8 flag, which the file list then reads as latin1.
  return found.toString('utf8') === name || found.toString('latin1') === name;
}
import { parsePlist } from './plist.js';
import { describeFileList, infoPlistFacts } from './ipa-contents.js';
import { parseMachO } from './macho.js';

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
/** How much of the main program's compressed data is downloaded; thin programs need under 5 KB (roadmap decision 31). */
export const MAIN_PROGRAM_CAP = 32 * 1024;
/** What that start may unpack to: far more than any load commands, and a limit on a hostile one. */
const MAIN_PROGRAM_MAX_INFLATED = 1024 * 1024;

/** An HTTP date header as ISO 8601, or null when it is missing or not a date. */
function isoDate(value) {
  const date = new Date(value ?? '');
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** Parses Retry-After (seconds or an HTTP date) into milliseconds from `now`. */
export function parseRetryAfter(value, now = Date.now()) {
  if (!value) return null;
  if (/^\d+$/.test(value.trim())) return Number(value.trim()) * 1000;
  const date = Date.parse(value);
  return Number.isNaN(date) ? null : Math.max(0, date - now);
}

/**
 * The record's `appStore`, from an opened IPA's iTunesMetadata.plist: null when the file is broken or over the
 * cap. The file holds the downloader's Apple ID, so its bytes go only to parseAppStore, which keeps an allowlist.
 */
async function readAppStore(ipa) {
  try {
    return parseAppStore(await ipa.readZipEntry('iTunesMetadata.plist', { maxCompressed: MAX_PLIST_BYTES, maxBytes: MAX_PLIST_BYTES }));
  } catch (error) {
    if (!(error instanceof FileError)) throw error;
    return null;
  }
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
 * The record's `main`: what the load commands at the start of the main program say, from one more range
 * request. Returns { loads, encrypted, minOS } or { unread: reason }: the program is untrusted, and whatever
 * is wrong with it never fails the record. Host trouble is thrown, as for any other request.
 */
async function readMainProgram(ipa, appFolder, executable) {
  if (!executable) return { unread: 'Info.plist names no executable' };
  const path = `${appFolder}${executable}`;
  const entry = ipa.entries.find((candidate) => candidate.name.replaceAll('\\', '/') === path);
  if (!entry) return { unread: `${shownName(executable)} is not in the zip` };
  let start;
  try {
    start = await ipa.readZipEntry(entry.name, { maxCompressed: MAIN_PROGRAM_CAP, maxBytes: MAIN_PROGRAM_MAX_INFLATED, partial: true });
  } catch (error) {
    if (!(error instanceof FileError)) throw error;
    return { unread: error.message };
  }
  const { unread, loads, encrypted, minOS } = parseMachO(start, { maxBytes: MAIN_PROGRAM_MAX_INFLATED });
  return unread ? { unread } : { loads, encrypted, minOS };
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

  /** The file's size, and when the host says it last changed: only a good `HEAD` is asked about that. */
  async function size(url, cache) {
    const head = await request(url, { method: 'HEAD', what: 'HEAD' });
    await head.body?.cancel().catch(() => {});
    const lastModified = head.ok ? isoDate(head.headers.get('last-modified')) : null;
    const length = Number(head.headers.get('content-length'));
    if (head.ok && Number.isSafeInteger(length) && length > 0) return { length, lastModified };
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
      return { length: cache.whole.length, lastModified };
    }
    await probe.body?.cancel().catch(() => {});
    if (probe.status !== 206) classifyStatus(probe, 'Size probe', now());
    const total = Number(probe.headers.get('content-range')?.split('/')[1]);
    if (!Number.isSafeInteger(total) || total <= 0) throw new FileError('The host did not report the file size.');
    return { length: total, lastModified };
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

  /**
   * Reads one IPA's size and file list. Returns { size, lastModified, entries, shift, cache,
   * readZipEntry(name, options) } (shift: how much later than recorded the file list starts), or throws as readIpa does.
   */
  async function open(url) {
    const cache = { whole: null };
    const { length: totalLength, lastModified } = await size(url, cache);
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

    let list;
    try {
      list = parseCentralDirectoryLenient(directoryBytes, directory.count);
    } catch (error) {
      throw new FileError(error.message);
    }
    const ipa = { size: totalLength, lastModified, entries: list.entries, shift: list.shift, cache };
    ipa.readZipEntry = (name, options) => readZipEntry(url, ipa, name, options);
    return ipa;
  }

  /**
   * One file of an opened IPA, in one range request (two when its local header is unusually long). At most
   * `maxCompressed` bytes of its data are downloaded and at most `maxBytes` returned. Without `partial` an
   * entry over either cap is a FileError; with it, the result is the start of the entry, as far as the caps reach.
   */
  async function readZipEntry(url, { size: totalLength, entries, cache }, name, { maxCompressed = MAX_ENTRY_BYTES, maxBytes = MAX_ENTRY_BYTES, partial = false } = {}) {
    const shown = shownName(name);
    const what = `Zip entry ${shown}`;
    const entry = entries.find((candidate) => candidate.name === name);
    if (!entry) throw new FileError(`${shown} is not in the zip.`);
    const { method, compressedSize, localHeaderOffset } = entry;
    // Everything the file list says is checked before it is used to ask for bytes.
    if (localHeaderOffset + 30 > totalLength) throw new FileError(`${what}: the file list points outside the file.`);
    if (method !== 0 && method !== 8) throw new FileError(`Unsupported compression method ${method} for ${shown}.`);
    if (!partial && compressedSize > maxCompressed) throw new FileError(`${what}: over the ${maxCompressed} byte cap.`);
    const wanted = Math.min(compressedSize, maxCompressed);

    let start = localHeaderOffset;
    const first = localFileRange({ ...entry, compressedSize: wanted });
    let local = await range(url, start, Math.min(first.end, totalLength - 1), totalLength, what, cache);
    if (!isHeaderFor(local, name)) {
      const found = findLocalHeader(local, name);
      if (found === -1) throw new FileError(`${what}: not where the zip's file list says.`);
      start += found;
      local = local.subarray(found);
    }
    const dataStart = 30 + local.readUInt16LE(26) + local.readUInt16LE(28);
    const stop = Math.min(start + dataStart + wanted, totalLength);
    if (start + local.length < stop) {
      local = Buffer.concat([local, await range(url, start + local.length, stop - 1, totalLength, what, cache)]);
    }
    try {
      return inflateEntry({ name, method, compressedSize }, local.subarray(dataStart, dataStart + wanted), { maxBytes, partial });
    } catch (error) {
      if (error instanceof ZipError) throw new FileError(error.message);
      throw error;
    }
  }

  /** Returns the facts for one IPA URL, or throws HostTroubleError / ConnectionError / FileError. */
  async function readIpa(url) {
    const ipa = await open(url);
    const { size: totalLength, lastModified, entries, shift, cache } = ipa;
    // Some patched IPAs record slightly wrong offsets. Read what can be read, and say so (`damaged`).
    const damage = shift ? [`its file list starts ${shift} bytes later than the archive says`] : [];
    let contents;
    try {
      contents = describeFileList(entries);
    } catch (error) {
      throw new FileError(error.message);
    }
    const { appFolder, infoPlist: entry, ...inList } = contents;
    const appStore = inList.hasITunesMetadata ? await readAppStore(ipa) : null;
    const listFacts = { size: totalLength, ...inList, lastModified, appStore };
    // What only Info.plist can say is null when it was not read.
    const noPlist = {
      ...listFacts,
      bundleID: null,
      minOSVersion: null,
      deviceFamilies: null,
      version: null,
      buildVersion: null,
      displayName: null,
      executable: null,
      iconFiles: null,
      requiredCapabilities: null,
      permissions: null,
      main: null,
    };
    const partial = (reason) => ({ ...noPlist, damaged: [...damage, reason].join('; ') });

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
    let facts;
    try {
      try {
        plistBytes = readLocalFile(local, entry, { maxBytes: MAX_INFO_PLIST });
      } catch (error) {
        if (!(error instanceof ZipNeedMoreError) || start + error.needed > totalLength) throw error;
        local = await range(url, start, start + error.needed - 1, totalLength, 'Info.plist', cache);
        plistBytes = readLocalFile(local, entry, { maxBytes: MAX_INFO_PLIST });
      }
      facts = infoPlistFacts(parsePlist(plistBytes));
    } catch (error) {
      if (error instanceof HostTroubleError || error instanceof FileError) throw error;
      throw new FileError(`Info.plist: ${error.message}`);
    }
    // Outside the try above: trouble with this request is not the Info.plist's.
    const main = await readMainProgram(ipa, appFolder, facts.executable);
    return { ...listFacts, ...facts, main, ...(damage.length ? { damaged: damage.join('; ') } : {}) };
  }

  readIpa.open = open;
  return readIpa;
}

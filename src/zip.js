// Reads just enough of a zip (an IPA) to list its files and extract one small file,
// working from byte ranges so the whole archive never has to be downloaded (ADR-0003).
import { inflateRawSync } from 'node:zlib';

export class ZipError extends Error {}

/** Thrown when a buffer is too short; `needed` is how many bytes (from the same start) are required. */
export class ZipNeedMoreError extends ZipError {
  constructor(message, needed) {
    super(message);
    this.needed = needed;
  }
}

const EOCD = 0x06054b50;
const ZIP64_LOCATOR = 0x07064b50;
const ZIP64_EOCD = 0x06064b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;

/** How many bytes from the end to fetch: comment (max 65535) + EOCD (22) + ZIP64 record/locator, with room. */
export const TAIL_BYTES = 131072;

/**
 * Finds the central directory from the last bytes of a zip.
 * `tail` is the end of the file; `totalLength` is the file's full size.
 * Returns { offset, size, count } with absolute offsets.
 */
export function findCentralDirectory(tail, totalLength) {
  const tailStart = totalLength - tail.length;
  let eocd = -1;
  for (let i = tail.length - 22; i >= Math.max(0, tail.length - 22 - 65535); i -= 1) {
    if (tail.readUInt32LE(i) === EOCD) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new ZipError('Not a zip: no end-of-central-directory record found.');

  let count = tail.readUInt16LE(eocd + 10);
  let size = tail.readUInt32LE(eocd + 12);
  let offset = tail.readUInt32LE(eocd + 16);

  if (count === 0xffff || size === 0xffffffff || offset === 0xffffffff) {
    const locator = eocd - 20;
    if (locator < 0 || tail.readUInt32LE(locator) !== ZIP64_LOCATOR) {
      throw new ZipError('ZIP64 archive without a ZIP64 locator.');
    }
    const recordAbsolute = Number(tail.readBigUInt64LE(locator + 8));
    const record = recordAbsolute - tailStart;
    if (record < 0 || record + 56 > tail.length || tail.readUInt32LE(record) !== ZIP64_EOCD) {
      throw new ZipError('ZIP64 end-of-central-directory record is outside the downloaded tail.');
    }
    count = Number(tail.readBigUInt64LE(record + 32));
    size = Number(tail.readBigUInt64LE(record + 40));
    offset = Number(tail.readBigUInt64LE(record + 48));
  }
  if (offset + size > totalLength) throw new ZipError('Central directory points past the end of the file.');
  return { offset, size, count };
}

/** Parses central directory bytes into entries. */
export function parseCentralDirectory(buffer) {
  const entries = [];
  let p = 0;
  while (p + 46 <= buffer.length && buffer.readUInt32LE(p) === CENTRAL) {
    const flags = buffer.readUInt16LE(p + 8);
    const method = buffer.readUInt16LE(p + 10);
    let compressedSize = buffer.readUInt32LE(p + 20);
    let uncompressedSize = buffer.readUInt32LE(p + 24);
    const nameLength = buffer.readUInt16LE(p + 28);
    const extraLength = buffer.readUInt16LE(p + 30);
    const commentLength = buffer.readUInt16LE(p + 32);
    let localHeaderOffset = buffer.readUInt32LE(p + 42);
    const nameBytes = buffer.subarray(p + 46, p + 46 + nameLength);
    const name = nameBytes.toString(flags & 0x0800 ? 'utf8' : 'latin1');

    // ZIP64 extra field: only the values that overflowed are present, in this order.
    const extra = buffer.subarray(p + 46 + nameLength, p + 46 + nameLength + extraLength);
    for (let e = 0; e + 4 <= extra.length; ) {
      const id = extra.readUInt16LE(e);
      const length = extra.readUInt16LE(e + 2);
      if (id === 0x0001) {
        let q = e + 4;
        if (uncompressedSize === 0xffffffff) { uncompressedSize = Number(extra.readBigUInt64LE(q)); q += 8; }
        if (compressedSize === 0xffffffff) { compressedSize = Number(extra.readBigUInt64LE(q)); q += 8; }
        if (localHeaderOffset === 0xffffffff) { localHeaderOffset = Number(extra.readBigUInt64LE(q)); q += 8; }
      }
      e += 4 + length;
    }

    entries.push({ name, method, compressedSize, uncompressedSize, localHeaderOffset });
    p += 46 + nameLength + extraLength + commentLength;
  }
  if (entries.length === 0 && buffer.length > 0) throw new ZipError('Could not read the central directory.');
  return entries;
}

/**
 * Like parseCentralDirectory, but copes with archives whose recorded file-list offset is a little short
 * (seen in some patched IPAs): when the list does not start where recorded, the first position from which
 * exactly `expectedCount` entries parse is used. Returns { entries, shift } (shift = bytes skipped).
 */
export function parseCentralDirectoryLenient(buffer, expectedCount) {
  if (buffer.length >= 4 && buffer.readUInt32LE(0) === CENTRAL) return { entries: parseCentralDirectory(buffer), shift: 0 };
  const signature = Buffer.from([0x50, 0x4b, 0x01, 0x02]);
  for (let i = buffer.indexOf(signature, 1), tries = 0; i !== -1 && tries < 16; i = buffer.indexOf(signature, i + 1), tries += 1) {
    try {
      const entries = parseCentralDirectory(buffer.subarray(i));
      if (entries.length === expectedCount) return { entries, shift: i };
    } catch {
      // keep looking
    }
  }
  throw new ZipError('Could not read the central directory.');
}

/** Finds the local header of `name` inside `buffer` (for archives whose recorded offsets are wrong); -1 if absent. */
export function findLocalHeader(buffer, name) {
  const signature = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
  const wanted = Buffer.from(name, 'utf8');
  for (let i = buffer.indexOf(signature); i !== -1 && i + 30 <= buffer.length; i = buffer.indexOf(signature, i + 1)) {
    const nameLength = buffer.readUInt16LE(i + 26);
    if (nameLength === wanted.length && buffer.subarray(i + 30, i + 30 + nameLength).equals(wanted)) return i;
  }
  return -1;
}

/**
 * The byte range to fetch for one file's local header and data. Local headers may carry a different
 * extra field than the central directory, so a margin is added; readLocalFile asks for more if needed.
 */
export function localFileRange(entry, margin = 1024) {
  const start = entry.localHeaderOffset;
  const end = start + 30 + Buffer.byteLength(entry.name) + margin + entry.compressedSize - 1;
  return { start, end };
}

/** Extracts one file from a buffer that starts at its local header. Supports stored (0) and deflated (8); output is capped at maxBytes. */
export function readLocalFile(buffer, entry, { maxBytes = 64 * 1024 * 1024 } = {}) {
  if (buffer.length < 30) throw new ZipNeedMoreError('Local header is incomplete.', 30);
  if (buffer.readUInt32LE(0) !== LOCAL) throw new ZipError(`No local header for ${entry.name}.`);
  const dataStart = 30 + buffer.readUInt16LE(26) + buffer.readUInt16LE(28);
  const needed = dataStart + entry.compressedSize;
  if (buffer.length < needed) throw new ZipNeedMoreError(`Need ${needed} bytes for ${entry.name}.`, needed);
  const data = buffer.subarray(dataStart, needed);
  if (entry.method === 0) return Buffer.from(data);
  if (entry.method === 8) {
    try {
      return inflateRawSync(data, { maxOutputLength: maxBytes });
    } catch (error) {
      throw new ZipError(`Could not inflate ${entry.name}: ${error.message}`);
    }
  }
  throw new ZipError(`Unsupported compression method ${entry.method} for ${entry.name}.`);
}

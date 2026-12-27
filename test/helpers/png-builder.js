// Hand-builds tiny PNGs, standard and Apple's CgBI kind, for tests.
import { crc32, deflateRawSync, deflateSync, inflateSync } from 'node:zlib';

export const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export function chunk(type, data = Buffer.alloc(0)) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'latin1');
  Buffer.from(data).copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

export const png = (...chunks) => Buffer.concat([SIGNATURE, ...chunks]);

export function header({ width, height, bitDepth = 8, colorType = 6, compression = 0, filter = 0, interlace = 0 }) {
  const data = Buffer.alloc(13);
  data.writeUInt32BE(width, 0);
  data.writeUInt32BE(height, 4);
  data.set([bitDepth, colorType, compression, filter, interlace], 8);
  return chunk('IHDR', data);
}

const paeth = (a, b, c) => {
  const p = a + b - c;
  const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
  if (pa <= pb && pa <= pc) return a;
  return pb <= pc ? b : c;
};

/** Filters rows of raw samples; `filters[y]` is the PNG filter type of row y. Returns the unpacked IDAT bytes. */
export function filterRows(rows, bpp, filters = []) {
  const parts = rows.map((row, y) => {
    const type = filters[y] ?? 0;
    const above = y > 0 ? rows[y - 1] : [];
    const bytes = row.map((value, x) => {
      const a = x >= bpp ? row[x - bpp] : 0;
      const b = above[x] ?? 0;
      const c = x >= bpp ? (above[x - bpp] ?? 0) : 0;
      const predicted = [0, a, b, (a + b) >> 1, paeth(a, b, c)][type] ?? 0;
      return (value - predicted) & 0xff;
    });
    return Buffer.from([type, ...bytes]);
  });
  return Buffer.concat(parts);
}

/**
 * A CgBI PNG from rows of stored samples (BGR or premultiplied BGRA).
 * `before` are extra chunks between IHDR and IDAT; `idatParts` splits the data over several IDAT chunks.
 */
export function cgbiPNG(rows, { colorType = 6, filters = [], before = [], idatParts = 1, raw = null } = {}) {
  const bpp = colorType === 2 ? 3 : 4;
  const data = deflateRawSync(raw ?? filterRows(rows, bpp, filters));
  const size = Math.ceil(data.length / idatParts);
  const idats = [];
  for (let start = 0; start < data.length; start += size) idats.push(chunk('IDAT', data.subarray(start, start + size)));
  return png(
    chunk('CgBI', Buffer.from([0x50, 0x00, 0x20, 0x02])),
    header({ width: rows[0].length / bpp, height: rows.length, colorType }),
    ...before,
    ...idats,
    chunk('IEND'),
  );
}

export function standardPNG(rows, { colorType = 6, filters = [] } = {}) {
  const bpp = colorType === 2 ? 3 : 4;
  return png(
    header({ width: rows[0].length / bpp, height: rows.length, colorType }),
    chunk('IDAT', deflateSync(filterRows(rows, bpp, filters))),
    chunk('IEND'),
  );
}

export function chunksOf(buffer) {
  const chunks = [];
  for (let at = 8; at < buffer.length; ) {
    const length = buffer.readUInt32BE(at);
    chunks.push({
      type: buffer.toString('latin1', at + 4, at + 8),
      data: buffer.subarray(at + 8, at + 8 + length),
      crcOk: buffer.readUInt32BE(at + 8 + length) === crc32(buffer.subarray(at + 4, at + 8 + length)),
    });
    at += 12 + length;
  }
  return chunks;
}

/** Decodes an 8-bit RGB or RGBA PNG (with a zlib header) back to rows of samples. */
export function decodeRows(buffer) {
  const chunks = chunksOf(buffer);
  const ihdr = chunks.find((entry) => entry.type === 'IHDR').data;
  const bpp = ihdr[9] === 2 ? 3 : 4;
  const stride = ihdr.readUInt32BE(0) * bpp;
  const data = inflateSync(Buffer.concat(chunks.filter((entry) => entry.type === 'IDAT').map((entry) => entry.data)));
  const rows = [];
  for (let at = 0; at < data.length; at += stride + 1) {
    const type = data[at];
    const above = rows.at(-1) ?? [];
    const row = [];
    for (let x = 0; x < stride; x += 1) {
      const a = x >= bpp ? row[x - bpp] : 0;
      const b = above[x] ?? 0;
      const c = x >= bpp ? (above[x - bpp] ?? 0) : 0;
      row.push((data[at + 1 + x] + [0, a, b, (a + b) >> 1, paeth(a, b, c)][type]) & 0xff);
    }
    rows.push(row);
  }
  return rows;
}

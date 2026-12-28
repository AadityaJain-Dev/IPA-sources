// Turns an app icon into a standard PNG. Icons in an IPA are usually Apple's altered "CgBI" PNG, which
// browsers and Stores cannot show: an extra CgBI chunk, IDAT data without a zlib header, and pixels
// stored as BGR or premultiplied BGRA. The bytes are untrusted, so every chunk is checked. No dependencies.
import { crc32, deflateSync, inflateRawSync } from 'node:zlib';

export const MAX_SIDE = 1024;
/** Cap on the file read and on the file written. */
export const MAX_BYTES = 4 * 1024 * 1024;

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
/** The bit depths the PNG standard allows for each colour type. */
const BIT_DEPTHS = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] };
/** Chunks carried over from a CgBI file: the ones that say what its colours mean. */
const COLOUR_CHUNKS = new Set(['cHRM', 'gAMA', 'iCCP', 'sRGB']);

/**
 * A standard PNG is returned as is and a CgBI PNG is converted. Anything else gives null: not a PNG,
 * broken, over a cap, or a CgBI kind that is not converted (interlaced, or not 8-bit RGB or RGBA).
 * Never throws. The pixel data of a standard PNG is not inflated.
 */
export function toStandardPNG(buffer) {
  const image = readPNG(buffer);
  if (!image) return null;
  return image.cgbi ? convert(image) : buffer;
}

/** Walks every chunk and checks its length, type, CRC and place. Null for anything that is not a whole PNG. */
export function readPNG(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length > MAX_BYTES) return null;
  if (!buffer.subarray(0, SIGNATURE.length).equals(SIGNATURE)) return null;

  const image = { cgbi: false, ihdr: null, colour: [], idat: [], palette: null, transparency: null };
  let previous = null;
  for (let at = SIGNATURE.length; at + 12 <= buffer.length; ) {
    const length = buffer.readUInt32BE(at);
    const end = at + 12 + length;
    if (end > buffer.length) return null;
    const type = buffer.toString('latin1', at + 4, at + 8);
    if (!/^[A-Za-z]{4}$/.test(type)) return null;
    if (buffer.readUInt32BE(end - 4) !== crc32(buffer.subarray(at + 4, end - 4))) return null;
    const data = buffer.subarray(at + 8, end - 4);

    if (type === 'CgBI') {
      if (at !== SIGNATURE.length || length !== 4) return null;
      image.cgbi = true;
    } else if (!image.ihdr) {
      if (type !== 'IHDR' || !(image.ihdr = readHeader(data))) return null;
      image.ihdr.chunk = buffer.subarray(at, end);
    } else if (type === 'IHDR') {
      return null;
    } else if (type === 'IDAT') {
      if (image.idat.length && previous !== 'IDAT') return null;
      image.idat.push(data);
    } else if (type === 'IEND') {
      return length === 0 && image.idat.length && end === buffer.length ? image : null;
    } else if (type[0] <= 'Z' && type !== 'PLTE') {
      return null; // A critical chunk no decoder would know.
    } else if (type === 'PLTE') {
      image.palette = data;
    } else if (type === 'tRNS') {
      image.transparency = data;
    } else if (COLOUR_CHUNKS.has(type) && !image.idat.length) {
      image.colour.push(buffer.subarray(at, end));
    }
    previous = type;
    at = end;
  }
  return null; // Cut off before IEND.
}

function readHeader(data) {
  if (data.length !== 13) return null;
  const width = data.readUInt32BE(0);
  const height = data.readUInt32BE(4);
  const [bitDepth, colorType, compression, filterMethod, interlace] = data.subarray(8);
  if (!width || !height || width > MAX_SIDE || height > MAX_SIDE) return null;
  if (!BIT_DEPTHS[colorType]?.includes(bitDepth) || compression || filterMethod || interlace > 1) return null;
  return { width, height, bitDepth, colorType, interlace };
}

function convert({ ihdr, colour, idat, transparency }) {
  const { width, height, bitDepth, colorType, interlace } = ihdr;
  // A tRNS colour would need swapping too, and no icon is expected to have one.
  if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6) || interlace || transparency) return null;
  const bpp = colorType === 6 ? 4 : 3;
  const stride = width * bpp;
  const size = height * (stride + 1); // Each row starts with its filter type.

  let data;
  try {
    data = inflateRawSync(Buffer.concat(idat), { maxOutputLength: size });
  } catch {
    return null;
  }
  if (data.length !== size) return null;
  for (let at = 0; at < size; at += stride + 1) if (data[at] > 4) return null;

  applyFilters(data, stride, bpp, 1);
  toRGB(data, stride, bpp);
  // Each row keeps its filter type, so the output stays about as small as the input.
  applyFilters(data, stride, bpp, -1);

  const out = Buffer.concat([
    SIGNATURE,
    ihdr.chunk,
    ...colour,
    chunk('IDAT', deflateSync(data, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  return out.length <= MAX_BYTES ? out : null;
}

/**
 * Works in place: sign 1 undoes the rows' PNG filters (first byte to last), sign -1 applies them
 * again (last byte to first), so that the neighbours a prediction reads are always unfiltered.
 */
export function applyFilters(data, stride, bpp, sign) {
  const rowLength = stride + 1;
  const height = data.length / rowLength;
  for (let i = 0; i < height; i += 1) {
    const y = sign > 0 ? i : height - 1 - i;
    const start = y * rowLength + 1;
    const type = data[start - 1];
    if (!type) continue;
    for (let j = 0; j < stride; j += 1) {
      const x = sign > 0 ? j : stride - 1 - j;
      const at = start + x;
      const left = x >= bpp ? data[at - bpp] : 0;
      const up = y > 0 ? data[at - rowLength] : 0;
      const upLeft = x >= bpp && y > 0 ? data[at - rowLength - bpp] : 0;
      data[at] += sign * predict(type, left, up, upLeft); // A Buffer wraps at 256.
    }
  }
}

function predict(type, left, up, upLeft) {
  if (type === 1) return left;
  if (type === 2) return up;
  if (type === 3) return (left + up) >> 1;
  const estimate = left + up - upLeft;
  const toLeft = Math.abs(estimate - left);
  const toUp = Math.abs(estimate - up);
  const toUpLeft = Math.abs(estimate - upLeft);
  if (toLeft <= toUp && toLeft <= toUpLeft) return left;
  return toUp <= toUpLeft ? up : upLeft;
}

/** BGR(A) to RGB(A), undoing the premultiplied alpha. */
function toRGB(data, stride, bpp) {
  for (let row = 0; row < data.length; row += stride + 1) {
    for (let at = row + 1; at <= row + stride; at += bpp) {
      const blue = data[at];
      data[at] = data[at + 2];
      data[at + 2] = blue;
      const alpha = bpp === 4 ? data[at + 3] : 255;
      if (alpha === 255) continue;
      for (let channel = at; channel < at + 3; channel += 1) {
        data[channel] = alpha ? Math.min(255, Math.round((data[channel] * 255) / alpha)) : 0;
      }
    }
  }
}

function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'latin1');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

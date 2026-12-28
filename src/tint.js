// A tint colour from an icon (spec "Source File format", `tintColor`): the most common strong colour of a standard PNG,
// else the average of its opaque pixels, darkened until white text on it can be read. The bytes are untrusted. No
// dependencies.
import { inflateSync } from 'node:zlib';
import { readPNG, applyFilters } from './cgbi.js';

/** At most this many pixels a side are looked at. */
const SAMPLES = 64;
const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
/** A strong colour: its largest channel at least this much (not near-black)… */
const DARKEST = 48;
/** …its smallest at most this much (not near-white)… */
const LIGHTEST = 230;
/** …and its saturation, as HSV has it, at least this much. */
const SATURATION = 0.25;
/** The contrast white text needs on the tint. */
const CONTRAST = 3;

/** Six hex digits for the PNG in `buffer`, or null: not a standard PNG that can be read, or nothing opaque. */
export function tintOf(buffer) {
  const pixels = samplePixels(buffer);
  if (!pixels?.length) return null;
  // Strong colours are counted in 8 × 8 × 8 boxes, so that the shades of one colour count together.
  const boxes = new Map();
  for (const pixel of pixels) {
    const max = Math.max(...pixel);
    const min = Math.min(...pixel);
    if (max < DARKEST || min > LIGHTEST || (max - min) / max < SATURATION) continue;
    const box = pixel.reduce((key, value) => key * 8 + (value >> 5), 0);
    if (!boxes.has(box)) boxes.set(box, []);
    boxes.get(box).push(pixel);
  }
  let common = null;
  for (const box of boxes.values()) if (!common || box.length > common.length) common = box;
  return darkened(average(common ?? pixels)).map((value) => value.toString(16).padStart(2, '0')).join('');
}

const average = (pixels) => [0, 1, 2].map((channel) => Math.round(pixels.reduce((sum, pixel) => sum + pixel[channel], 0) / pixels.length));

/** The colour, its channels scaled down together until white on it has the contrast. */
function darkened(colour) {
  for (let step = 255; ; step -= 1) {
    const scaled = colour.map((value) => Math.round((value * step) / 255));
    const [r, g, b] = scaled.map((value) => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4));
    if (1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05) >= CONTRAST) return scaled;
  }
}

/**
 * The opaque pixels of an even grid over the picture, as [r, g, b] of 0 to 255. Null when it cannot be read: a CgBI or
 * interlaced PNG, or a broken one.
 */
function samplePixels(buffer) {
  const image = readPNG(buffer);
  if (!image || image.cgbi || image.ihdr.interlace) return null;
  const { width, height, bitDepth, colorType } = image.ihdr;
  const channels = CHANNELS[colorType];
  const stride = Math.ceil((width * channels * bitDepth) / 8);
  const size = height * (stride + 1);
  let data;
  try {
    data = inflateSync(Buffer.concat(image.idat), { maxOutputLength: size });
  } catch {
    return null;
  }
  if (data.length !== size) return null;
  for (let at = 0; at < size; at += stride + 1) if (data[at] > 4) return null;
  applyFilters(data, stride, Math.max(1, (channels * bitDepth) / 8), 1);

  const { palette, transparency } = image;
  if (colorType === 3 && !palette) return null;
  /** The sample of one channel of one pixel, as stored. */
  const sample = (x, y, channel) => {
    const row = y * (stride + 1) + 1;
    const index = x * channels + channel;
    if (bitDepth === 16) return data.readUInt16BE(row + index * 2);
    if (bitDepth === 8) return data[row + index];
    const bit = index * bitDepth;
    return (data[row + (bit >> 3)] >> (8 - bitDepth - (bit % 8))) & ((1 << bitDepth) - 1);
  };
  const to8Bit = (value) => (bitDepth === 16 ? value >> 8 : Math.round((value * 255) / ((1 << bitDepth) - 1)));
  // In greyscale and RGB, tRNS names the one colour that is transparent.
  const hidden = transparency && (colorType === 0 || colorType === 2) && transparency.length === channels * 2 ? Array.from({ length: channels }, (_, i) => transparency.readUInt16BE(i * 2)) : null;

  const pixels = [];
  const across = Math.min(width, SAMPLES);
  const down = Math.min(height, SAMPLES);
  for (let j = 0; j < down; j += 1) {
    const y = Math.floor(((j + 0.5) * height) / down);
    for (let i = 0; i < across; i += 1) {
      const x = Math.floor(((i + 0.5) * width) / across);
      const values = Array.from({ length: channels }, (_, channel) => sample(x, y, channel));
      if (colorType === 3) {
        const [index] = values;
        if (index * 3 + 3 > palette.length) return null;
        if ((transparency?.[index] ?? 255) >= 128) pixels.push([...palette.subarray(index * 3, index * 3 + 3)]);
        continue;
      }
      if (hidden?.every((value, channel) => value === values[channel])) continue;
      if ((colorType === 4 || colorType === 6) && to8Bit(values[channels - 1]) < 128) continue;
      pixels.push((channels >= 3 ? values.slice(0, 3) : [values[0], values[0], values[0]]).map(to8Bit));
    }
  }
  return pixels;
}

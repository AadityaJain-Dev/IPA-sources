// Parses Apple property lists (an app's Info.plist) in XML or binary (bplist00) form. No dependencies.
//
// The files are third-party and untrusted, and one that hangs would stop the daily run. So every limit below is far
// past what a real Info.plist needs (a few KB, under 10 levels deep), and time and memory stay bounded. No error
// message quotes the file: an iTunesMetadata.plist holds the downloader's Apple ID.

export class PlistError extends Error {}

const MAX_FILE_BYTES = 8 * 1024 * 1024;
/** Containers inside containers. */
const MAX_DEPTH = 64;
/** Values in the result. A binary plist value that is referenced twice counts twice. */
const MAX_OBJECTS = 100_000;
/** Bytes of binary plist strings and data in the result, again counted for every reference. */
const MAX_EXPANDED_BYTES = 16 * 1024 * 1024;
const MAX_INTEGER_LENGTH = 40;

/** Parses a plist buffer into plain JS values (dict -> object, array -> array, data -> Buffer, date -> string). */
export function parsePlist(buffer) {
  try {
    return parse(buffer);
  } catch (error) {
    if (error instanceof PlistError) throw error;
    // A built-in error can quote the file (BigInt, String.fromCodePoint), so its message is dropped.
    throw new PlistError('Plist could not be read.');
  }
}

function parse(buffer) {
  if (buffer.length > MAX_FILE_BYTES) throw new PlistError('Plist is too large.');
  if (buffer.length >= 8 && buffer.toString('latin1', 0, 8) === 'bplist00') return parseBinary(buffer);
  let text = buffer.toString('utf8');
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  if (!/<plist[\s>]/.test(text)) throw new PlistError('Not a plist.');
  return parseXml(text);
}

/** Call once for every value read, with the number of containers around it. */
function valueCounter() {
  let count = 0;
  return (depth) => {
    if (depth > MAX_DEPTH) throw new PlistError('Plist is nested too deeply.');
    count += 1;
    if (count > MAX_OBJECTS) throw new PlistError('Plist has too many values.');
  };
}

// ---- Binary ----------------------------------------------------------------

function parseBinary(buffer) {
  if (buffer.length < 40) throw new PlistError('Binary plist is too short.');
  const trailer = buffer.length - 32;
  const offsetSize = buffer[trailer + 6];
  const refSize = buffer[trailer + 7];
  const objectCount = Number(buffer.readBigUInt64BE(trailer + 8));
  const top = Number(buffer.readBigUInt64BE(trailer + 16));
  const tableOffset = Number(buffer.readBigUInt64BE(trailer + 24));
  if (!offsetSize || !refSize || offsetSize > 8 || refSize > 8 || tableOffset + objectCount * offsetSize > trailer || top >= objectCount) {
    throw new PlistError('Binary plist trailer is invalid.');
  }
  const readUInt = (position, size) => {
    if (position + size > buffer.length) throw new PlistError('Binary plist is truncated.');
    return size <= 6 ? buffer.readUIntBE(position, size) : Number(buffer.readBigUInt64BE(position));
  };
  const offsetOf = (index) => readUInt(tableOffset + index * offsetSize, offsetSize);

  // The objects being read, from the top one down: a reference back into it is a loop, and its size is the depth.
  const parsing = new Set();
  const countValue = valueCounter();
  let expandedBytes = 0;
  const readObject = (index) => {
    if (index >= objectCount) throw new PlistError('Binary plist reference is out of range.');
    if (parsing.has(index)) throw new PlistError('Binary plist contains a reference loop.');
    countValue(parsing.size);
    parsing.add(index);
    try {
      return readAt(offsetOf(index));
    } finally {
      parsing.delete(index);
    }
  };

  const lengthAt = (position, low) => {
    if (low !== 0x0f) return { length: low, start: position + 1 };
    const marker = buffer[position + 1];
    if (marker >> 4 !== 0x1) throw new PlistError('Binary plist length is not an integer.');
    const size = 1 << (marker & 0x0f);
    return { length: readUInt(position + 2, size), start: position + 2 + size };
  };

  /** The bytes of a string or data object, `unit` bytes for each of its characters. */
  const contentAt = (position, low, unit = 1) => {
    const { length, start } = lengthAt(position, low);
    const bytes = slice(start, length * unit);
    expandedBytes += bytes.length;
    if (expandedBytes > MAX_EXPANDED_BYTES) throw new PlistError('Binary plist expands to too much data.');
    return bytes;
  };

  /** A reader of an array's or dictionary's references. The claimed length is checked before anything uses it. */
  const referencesAt = (position, low, perEntry) => {
    const { length, start } = lengthAt(position, low);
    slice(start, length * perEntry * refSize);
    if (length * perEntry > MAX_OBJECTS) throw new PlistError('Plist has too many values.');
    return { length, at: (i) => readObject(readUInt(start + i * refSize, refSize)) };
  };

  const readAt = (position) => {
    if (position >= buffer.length) throw new PlistError('Binary plist is truncated.');
    const marker = buffer[position];
    const high = marker >> 4;
    const low = marker & 0x0f;
    switch (high) {
      case 0x0:
        if (marker === 0x08) return false;
        if (marker === 0x09) return true;
        return null;
      case 0x1: {
        const size = 1 << low;
        if (position + 1 + size > buffer.length) throw new PlistError('Binary plist is truncated.');
        if (size === 8) {
          const value = buffer.readBigInt64BE(position + 1);
          return Number.isSafeInteger(Number(value)) ? Number(value) : value;
        }
        if (size === 16) return Number(buffer.readBigInt64BE(position + 9));
        return buffer.readUIntBE(position + 1, size);
      }
      case 0x2:
        return low === 2 ? buffer.readFloatBE(position + 1) : buffer.readDoubleBE(position + 1);
      case 0x3: {
        const seconds = buffer.readDoubleBE(position + 1);
        return new Date(Date.UTC(2001, 0, 1) + seconds * 1000).toISOString();
      }
      case 0x4:
        return Buffer.from(contentAt(position, low));
      case 0x5:
        return contentAt(position, low).toString('latin1');
      case 0x6:
        return Buffer.from(contentAt(position, low, 2)).swap16().toString('utf16le');
      case 0x8:
        return { UID: buffer.readUIntBE(position + 1, low + 1) };
      case 0xa: {
        const { length, at } = referencesAt(position, low, 1);
        return Array.from({ length }, (_, i) => at(i));
      }
      case 0xd: {
        const { length, at } = referencesAt(position, low, 2);
        const result = {};
        for (let i = 0; i < length; i += 1) {
          const key = at(i);
          if (typeof key !== 'string') throw new PlistError('Binary plist dictionary key is not a string.');
          result[key] = at(length + i);
        }
        return result;
      }
      default:
        throw new PlistError('Unsupported binary plist object type.');
    }
  };

  const slice = (start, length) => {
    if (start + length > buffer.length) throw new PlistError('Binary plist is truncated.');
    return buffer.subarray(start, start + length);
  };

  return readObject(top);
}

// ---- XML -------------------------------------------------------------------

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code) => {
    if (code[0] === '#') {
      const value = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return String.fromCodePoint(value);
    }
    return ENTITIES[code.toLowerCase()] ?? match;
  });
}

// Every pattern here must take linear time, also on input that never closes what it opens. So a declaration or a
// comment matches to the end of the file when it is unclosed (and is then kept), and a tag stops at the next `<`.
const dropIfClosed = (match, close) => (close ? '' : match);

function parseXml(source) {
  const text = source
    .replace(/<\?[\s\S]*?(\?>|$)/g, dropIfClosed)
    .replace(/<!--[\s\S]*?(-->|$)/g, dropIfClosed)
    .replace(/<!DOCTYPE[^>]*(>?)/gi, dropIfClosed);
  const tokens = [];
  const pattern = /<(\/?)([A-Za-z]+)(?![A-Za-z])([^<>]*)>|([^<]+)/g;
  for (const match of text.matchAll(pattern)) {
    if (match[4] !== undefined) tokens.push({ text: match[4] });
    else tokens.push({ close: match[1] === '/', name: match[2], selfClosing: match[3].endsWith('/') });
  }
  let i = 0;
  const skipWhitespace = () => {
    while (i < tokens.length && tokens[i].text !== undefined && tokens[i].text.trim() === '') i += 1;
  };
  const expectClose = (name) => {
    skipWhitespace();
    const token = tokens[i];
    if (!token || !token.close || token.name !== name) throw new PlistError(`Expected </${name}> in XML plist.`);
    i += 1;
  };
  const readText = (name) => {
    let value = '';
    while (i < tokens.length && tokens[i].text !== undefined) value += tokens[i++].text;
    expectClose(name);
    return decodeEntities(value);
  };

  const countValue = valueCounter();
  const readValue = (depth) => {
    countValue(depth);
    skipWhitespace();
    const token = tokens[i++];
    if (!token || token.close || token.text !== undefined) throw new PlistError('Unexpected content in XML plist.');
    const { name, selfClosing } = token;
    switch (name) {
      case 'dict': {
        const result = {};
        if (selfClosing) return result;
        for (;;) {
          skipWhitespace();
          const next = tokens[i];
          if (next?.close && next.name === 'dict') { i += 1; return result; }
          if (!next || next.name !== 'key' || next.close) throw new PlistError('Expected <key> in XML plist dict.');
          i += 1;
          const key = next.selfClosing ? '' : readText('key');
          skipWhitespace();
          const following = tokens[i];
          if (!following || following.close) throw new PlistError('Missing value for a key in XML plist.');
          result[key] = readValue(depth + 1);
        }
      }
      case 'array': {
        const result = [];
        if (selfClosing) return result;
        for (;;) {
          skipWhitespace();
          if (tokens[i]?.close && tokens[i].name === 'array') { i += 1; return result; }
          if (i >= tokens.length) throw new PlistError('Unclosed <array> in XML plist.');
          result.push(readValue(depth + 1));
        }
      }
      case 'string':
        return selfClosing ? '' : readText('string');
      case 'integer': {
        const value = readText('integer').trim();
        if (value.length > MAX_INTEGER_LENGTH) throw new PlistError('XML plist integer is too long.');
        const number = Number(value);
        return Number.isSafeInteger(number) ? number : BigInt(value);
      }
      case 'real':
        return Number(readText('real').trim());
      case 'true':
      case 'false':
        if (!selfClosing) expectClose(name);
        return name === 'true';
      case 'data':
        return Buffer.from(selfClosing ? '' : readText('data').replace(/\s+/g, ''), 'base64');
      case 'date':
        return readText('date').trim();
      case 'plist':
        return readValue(depth + 1);
      default:
        throw new PlistError('Unknown XML plist element.');
    }
  };

  return readValue(0);
}

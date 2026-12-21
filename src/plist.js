// Parses Apple property lists (an app's Info.plist) in XML or binary (bplist00) form. No dependencies.

export class PlistError extends Error {}

/** Parses a plist buffer into plain JS values (dict -> object, array -> array, data -> Buffer, date -> string). */
export function parsePlist(buffer) {
  if (buffer.length >= 8 && buffer.toString('latin1', 0, 8) === 'bplist00') return parseBinary(buffer);
  let text = buffer.toString('utf8');
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  if (!/<plist[\s>]/.test(text)) throw new PlistError('Not a plist.');
  return parseXml(text);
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
  if (!offsetSize || !refSize || tableOffset + objectCount * offsetSize > trailer || top >= objectCount) {
    throw new PlistError('Binary plist trailer is invalid.');
  }
  const readUInt = (position, size) => {
    if (position + size > buffer.length) throw new PlistError('Binary plist is truncated.');
    return size <= 6 ? buffer.readUIntBE(position, size) : Number(buffer.readBigUInt64BE(position));
  };
  const offsetOf = (index) => readUInt(tableOffset + index * offsetSize, offsetSize);

  const parsing = new Set();
  const readObject = (index) => {
    if (index >= objectCount) throw new PlistError('Binary plist reference is out of range.');
    if (parsing.has(index)) throw new PlistError('Binary plist contains a reference loop.');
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
      case 0x4: {
        const { length, start } = lengthAt(position, low);
        return Buffer.from(slice(start, length));
      }
      case 0x5: {
        const { length, start } = lengthAt(position, low);
        return slice(start, length).toString('latin1');
      }
      case 0x6: {
        const { length, start } = lengthAt(position, low);
        return Buffer.from(slice(start, length * 2)).swap16().toString('utf16le');
      }
      case 0x8:
        return { UID: buffer.readUIntBE(position + 1, low + 1) };
      case 0xa: {
        const { length, start } = lengthAt(position, low);
        return Array.from({ length }, (_, i) => readObject(readUInt(start + i * refSize, refSize)));
      }
      case 0xd: {
        const { length, start } = lengthAt(position, low);
        const result = {};
        for (let i = 0; i < length; i += 1) {
          const key = readObject(readUInt(start + i * refSize, refSize));
          result[String(key)] = readObject(readUInt(start + (length + i) * refSize, refSize));
        }
        return result;
      }
      default:
        throw new PlistError(`Unsupported binary plist marker 0x${marker.toString(16)}.`);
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

function parseXml(source) {
  const text = source
    .replace(/<\?[\s\S]*?\?>/g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<!DOCTYPE[\s\S]*?>/gi, '');
  const tokens = [];
  const pattern = /<(\/?)([A-Za-z]+)[^>]*?(\/?)>|([^<]+)/g;
  for (const match of text.matchAll(pattern)) {
    if (match[4] !== undefined) tokens.push({ text: match[4] });
    else tokens.push({ close: match[1] === '/', name: match[2], selfClosing: match[3] === '/' });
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

  const readValue = () => {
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
          if (!following || following.close) throw new PlistError(`Missing value for key "${key}" in XML plist.`);
          result[key] = readValue();
        }
      }
      case 'array': {
        const result = [];
        if (selfClosing) return result;
        for (;;) {
          skipWhitespace();
          if (tokens[i]?.close && tokens[i].name === 'array') { i += 1; return result; }
          if (i >= tokens.length) throw new PlistError('Unclosed <array> in XML plist.');
          result.push(readValue());
        }
      }
      case 'string':
        return selfClosing ? '' : readText('string');
      case 'integer': {
        const value = readText('integer').trim();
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
        return readValue();
      default:
        throw new PlistError(`Unknown XML plist element <${name}>.`);
    }
  };

  return readValue();
}

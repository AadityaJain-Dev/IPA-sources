// Reads an app's .strings file: old-style ("key" = "value";) in UTF-8 or UTF-16, or a binary or XML plist.
//
// The files are third-party and untrusted, so their size and what comes out are capped, and nothing here throws.

import { parsePlist } from './plist.js';

/** A real tweak's strings file is a few tens of KB. */
export const MAX_STRINGS_BYTES = 1024 * 1024;
export const MAX_ENTRIES = 5000;
const MAX_KEY_LENGTH = 256;
const MAX_VALUE_LENGTH = 1000;

/**
 * The strings of a .strings file as a Map of key to text, in the file's order (an XML or binary plist: the order
 * of its keys). An entry over the length caps is left out. A broken or oversized file gives an empty Map.
 */
export function parseStringsFile(buffer) {
  const result = new Map();
  if (!Buffer.isBuffer(buffer) || buffer.length > MAX_STRINGS_BYTES) return result;
  try {
    for (const [key, value] of pairs(buffer)) {
      if (typeof value !== 'string' || key.length > MAX_KEY_LENGTH || value.length > MAX_VALUE_LENGTH) continue;
      if (result.size === MAX_ENTRIES && !result.has(key)) break;
      result.set(key, value);
    }
  } catch {
    return new Map();
  }
  return result;
}

function pairs(buffer) {
  if (buffer.toString('latin1', 0, 8) === 'bplist00') return plistPairs(buffer);
  const text = decode(buffer);
  return text.trimStart().startsWith('<') ? plistPairs(Buffer.from(text)) : oldStylePairs(text);
}

function plistPairs(buffer) {
  const plist = parsePlist(buffer);
  const isDictionary =
    plist !== null && typeof plist === 'object' && !Array.isArray(plist) && !Buffer.isBuffer(plist);
  return isDictionary ? Object.entries(plist) : [];
}

/** UTF-16 by its BOM, or without one by the zero byte of a first ASCII character; otherwise UTF-8. */
function decode(buffer) {
  const [first, second] = buffer;
  let text;
  if ((first === 0xff && second === 0xfe) || (first > 0 && second === 0)) {
    text = buffer.toString('utf16le');
  } else if ((first === 0xfe && second === 0xff) || (first === 0 && second > 0)) {
    // A copy, because swap16 changes the bytes in place.
    text = Buffer.from(buffer.subarray(0, buffer.length - (buffer.length % 2))).swap16().toString('utf16le');
  } else {
    text = buffer.toString('utf8');
  }
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

// One token per match: space or a comment, a quoted string, an unquoted word, the opening of a string or comment
// that never closes, or any other character. The string pattern is unrolled so that it cannot backtrack badly.
const TOKEN =
  /\s+|\/\/[^\n\r]*|\/\*[\s\S]*?\*\/|"([^"\\]*(?:\\[\s\S][^"\\]*)*)"|([\w$:.-]+)|(\/\*|")|([\s\S])/gy;

function* oldStylePairs(text) {
  let key;
  let hasEquals = false;
  for (const [, quoted, word, unclosed, other] of text.matchAll(TOKEN)) {
    // Stopping here keeps the work linear: every later quote would scan to the end again.
    if (unclosed) return;
    const string = quoted === undefined ? word : unescape(quoted);
    if (string !== undefined) {
      if (hasEquals) {
        yield [key, string];
        key = undefined;
        hasEquals = false;
      } else {
        key = string;
      }
    } else if (other === '=') {
      hasEquals = key !== undefined;
    } else if (other !== undefined) {
      // "key"; on its own stands for "key" = "key";
      if (other === ';' && key !== undefined && !hasEquals) yield [key, key];
      key = undefined;
      hasEquals = false;
    }
  }
}

const ESCAPES = { a: '\x07', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t', v: '\v' };

const unescape = (text) =>
  text.replace(/\\(?:[Uu]([0-9a-fA-F]{4})|([0-7]{1,3})|([\s\S]))/g, (match, hex, octal, character) => {
    if (hex) return String.fromCharCode(parseInt(hex, 16));
    if (octal) return String.fromCharCode(parseInt(octal, 8));
    return ESCAPES[character] ?? character;
  });

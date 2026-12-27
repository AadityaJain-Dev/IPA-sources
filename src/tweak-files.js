// The Tweak files pass (spec "IPA inspection", *Tweak files pass*): each distinct tweak dylib is read once, from any
// IPA that holds it, and what it says about itself is kept. The file is third-party: it is only read as bytes, never
// run and never kept. What is kept from inside it is filtered, because build paths carry people's names, and is never
// logged or put in an error.
import { createHash } from 'node:crypto';
import { crc32 } from 'node:zlib';
import { FileError } from './ipa-reader.js';
import { parseMachO } from './macho.js';

const DYLIB = /\.dylib$/i;

// The biggest of the 155 distinct dylibs in the 50-IPA sample was 18 MB compressed and 39 MB unpacked.
const MAX_COMPRESSED = 32 * 1024 * 1024;
export const MAX_BYTES = 64 * 1024 * 1024;

const MAX_NAMES = 20;
const MAX_LOADS = 100;
const MAX_PATH = 256;
const MAX_URLS = 20;
const MAX_URL = 200;
const MAX_NAMED = 20;
const MAX_VERSIONED = 20;
const MAX_STRING = 100;

/** A path into someone's home folder, which names them. `/home/` inside a URL is a page, not a folder. */
const HOME_PATH = /\/Users\/|\\Users\\|(?<![\w.-])\/home\/|~[\w.-]*\//;
/**
 * An email address, also URL-encoded. `name@2x.png` is an image, not an address. One character before the `@` is
 * enough to tell, and asking for more would take quadratic time on a long run of letters.
 */
const EMAIL = /[\w.+-](?:@|%40)(?!\d+x\.)(?:[a-z0-9-]{1,63}\.)+[a-z]{2}/i;
/** Whether text holds a home path or an email address, either of which names a person. */
export const namesSomeone = (text) => HOME_PATH.test(text) || EMAIL.test(text);
const URL_IN_TEXT = /https:\/\/[^\s"'<>\\^`{|}]+/g;
const VERSION = /(?<![\d.])\d{1,4}\.\d{1,4}(?:\.\d{1,4}){0,2}(?!\.?\d)/;
const PRINTABLE_RUN = /[\x20-\x7e]{3,}/g;

/** The part of a file's name to look for in its strings: no `.dylib`, no version at the end. */
const ownName = (file) => file.toLowerCase().replace(DYLIB, '').replace(/[-_ ]v?\d[\d.]*$/, '');

/**
 * The strings worth keeping from a file seen under `names`: `https://` URLs, then short strings with one of those
 * names, then short strings with a version number. A string with a home path or an email address is left out whole.
 * Each kind is capped, in count and length. `skip` holds strings the record already keeps elsewhere.
 */
export function interestingStrings(buffer, names, skip = new Set()) {
  const own = names.map(ownName).filter((name) => name.length >= 3);
  const urls = new Set();
  const named = new Set();
  const versioned = new Set();
  const keep = (set, value, max) => {
    if (set.size < max) set.add(value);
  };
  // latin1 is one character per byte, so no byte can upset the reading.
  for (const [run] of buffer.toString('latin1').matchAll(PRINTABLE_RUN)) {
    if (skip.has(run) || namesSomeone(run)) continue;
    const found = run.match(URL_IN_TEXT);
    if (found) {
      for (const url of found) if (url.length <= MAX_URL) keep(urls, url, MAX_URLS);
      continue;
    }
    const text = run.trim();
    if (text.length > MAX_STRING) continue;
    const lower = text.toLowerCase();
    if (own.some((name) => lower.includes(name))) keep(named, text, MAX_NAMED);
    else if (VERSION.test(text)) keep(versioned, text, MAX_VERSIONED);
  }
  return [...urls, ...named, ...versioned];
}

/** A library path as it is kept: only its last part when it leads into a home folder. */
function keptPath(path) {
  const kept = path && HOME_PATH.test(path) ? path.split(/[/\\]/).pop() : path;
  return kept && kept.length <= MAX_PATH ? kept : null;
}

export const tweakFilesPass = {
  name: 'tweakFiles',
  store: 'tweak-files.jsonl',

  /** Every `.dylib` among the Tweak Files, keyed `crc32:size`. Each item has all the names its file is seen under. */
  keys(builds) {
    const names = new Map();
    const places = [];
    for (const { url, facts } of builds) {
      // A record read before version 2 has no `tweakFiles`.
      for (const { path, crc32, size } of facts.tweakFiles ?? []) {
        // One over the cap could never be read, so it costs no request.
        if (!DYLIB.test(path) || size > MAX_BYTES) continue;
        const key = `${crc32}:${size}`;
        if (!names.has(key)) names.set(key, new Set());
        names.get(key).add(path.split('/').pop());
        places.push({ key, url, path });
      }
    }
    const listed = new Map([...names].map(([key, set]) => [key, [...set].sort().slice(0, MAX_NAMES)]));
    return places.map((place) => ({ ...place, names: listed.get(place.key) }));
  },

  async read({ key, path, names }, { readFile }) {
    const bytes = await readFile(path, { maxCompressed: MAX_COMPRESSED, maxBytes: MAX_BYTES });
    // What is stored under a key must be that file, whatever the zip's file list said.
    if (`${crc32(bytes)}:${bytes.length}` !== key) throw new FileError("The file is not the one the zip's file list described.");
    const record = { sha256: createHash('sha256').update(bytes).digest('hex'), names };
    const program = parseMachO(bytes, { maxBytes: bytes.length });
    if (program.unread) return { ...record, unread: program.unread };
    const { installName, loads } = program;
    return {
      ...record,
      installName: keptPath(installName),
      loads: [...new Set(loads.map(keptPath).filter(Boolean))].slice(0, MAX_LOADS),
      strings: interestingStrings(bytes, names, new Set([installName, ...loads])),
    };
  },
};

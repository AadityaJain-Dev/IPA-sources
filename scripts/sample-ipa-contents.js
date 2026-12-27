// Throwaway measurement for ipa-reread 02 (.scratch/ipa-reread/issues/02-sample-ipa-contents.md): reads about 50
// IPAs from the facts store and reports what a version 2 re-read would find and cost. Not part of the pipeline.
//
//   node scripts/sample-ipa-contents.js [--facts <file>] [--size 50] [--main 10] [--report-only]
//
// It needs `origin/publish` fetched (to know each IPA's Source). Everything goes under .cache/: the bytes it read
// (.cache/sample/raw/), what each read cost (.cache/sample/results.json) and .cache/sample-report.md.
// A run resumes: an IPA already in results.json is not read again. --report-only reads nothing.
//
// Every downloaded byte is untrusted data: parsed with caps, never executed. iTunesMetadata.plist is never asked
// for; only its presence and size in the zip's file list are used.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { constants, inflateRawSync } from 'node:zlib';
import { loadConfig } from '../src/config.js';
import { factsKey, readFacts, STATUS } from '../src/facts-store.js';
import { hostKey } from '../src/inspector.js';
import { describeFileList, normalizeLibraryName } from '../src/ipa-contents.js';
import { SLOW_DOWN } from '../src/limited-fetch.js';
import { parsePlist } from '../src/plist.js';
import { fingerprintOf } from '../src/variants.js';
import { findCentralDirectory, findLocalHeader, localFileRange, parseCentralDirectory, parseCentralDirectoryLenient, readLocalFile, TAIL_BYTES, ZipNeedMoreError } from '../src/zip.js';

/** The cap on the start of the main program (spec "Small extra reads per IPA"). */
export const MAIN_CAP = 256 * 1024;
const MAX_CENTRAL_DIRECTORY = 64 * 1024 * 1024;
const MAX_INFO_PLIST = 8 * 1024 * 1024;
const MAX_INFLATED = 64 * 1024 * 1024;

// ---- Choosing the sample -----------------------------------------------------

/** A small seeded generator, so the same facts store gives the same sample. */
function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Splits the population into cells (group × tweaked or not) and says how many to take from each: at least one per
 * cell, about `tweakedShare` of the slots for tweaked builds, the rest by the square root of the cell's size.
 * Each cell's `order` is a shuffle of its members: the first `take` are the sample, the rest are reserves.
 */
export function pickSample(population, { size, tweakedShare, seed }) {
  const byCell = new Map();
  for (const item of population) {
    const key = `${item.group}\n${item.tweaked}`;
    if (!byCell.has(key)) byCell.set(key, { group: item.group, tweaked: item.tweaked, order: [] });
    byCell.get(key).order.push(item);
  }
  const next = random(seed);
  const cells = [...byCell.values()].sort((a, b) => a.group.localeCompare(b.group) || Number(b.tweaked) - Number(a.tweaked));
  for (const cell of cells) {
    cell.population = cell.order.length;
    cell.take = 0;
    for (let i = cell.order.length - 1; i > 0; i -= 1) {
      const j = Math.floor(next() * (i + 1));
      [cell.order[i], cell.order[j]] = [cell.order[j], cell.order[i]];
    }
  }
  let left = size;
  const give = (cell) => {
    cell.take += 1;
    left -= 1;
  };
  for (const cell of [...cells].sort((a, b) => b.population - a.population)) if (left > 0) give(cell);
  const fill = (kind, target) => {
    const mine = cells.filter(kind);
    const taken = () => mine.reduce((n, cell) => n + cell.take, 0);
    while (left > 0 && taken() < target) {
      const open = mine.filter((cell) => cell.take < cell.population);
      if (!open.length) return;
      give(open.reduce((best, cell) => (Math.sqrt(cell.population) / (cell.take + 0.5) > Math.sqrt(best.population) / (best.take + 0.5) ? cell : best)));
    }
  };
  const tweakedTarget = Math.round(size * tweakedShare);
  fill((cell) => cell.tweaked, tweakedTarget);
  fill((cell) => !cell.tweaked, size - tweakedTarget);
  fill(() => true, size);
  return cells;
}

// ---- The file list -------------------------------------------------------------

/** parseCentralDirectory's entries plus each file's CRC32 and DOS date and time. */
export function listEntries(centralDirectory) {
  const entries = parseCentralDirectory(centralDirectory);
  let p = 0;
  return entries.map((entry) => {
    const time = centralDirectory.readUInt32LE(p + 12);
    const crc32 = centralDirectory.readUInt32LE(p + 16);
    p += 46 + centralDirectory.readUInt16LE(p + 28) + centralDirectory.readUInt16LE(p + 30) + centralDirectory.readUInt16LE(p + 32);
    return { ...entry, crc32, time };
  });
}

function dosTime(value) {
  const date = value >>> 16;
  const time = value & 0xffff;
  const [year, month, day] = [(date >>> 9) + 1980, (date >>> 5) & 15, date & 31];
  if (!month || month > 12 || !day) return null;
  const two = (n) => String(n).padStart(2, '0');
  return `${year}-${two(month)}-${two(day)}T${two(time >>> 11)}:${two((time >>> 5) & 63)}:${two((time & 31) * 2)}`;
}

const isDylib = (path) => /\.dylib$/i.test(path) && !/(^|\/)libswift[^/]*$/i.test(path);
const bundleOf = (path) => path.match(/^(.*?([^/]+)\.bundle)\//i);

/** What version 2 would take from the file list (spec "New facts kept"), plus what this measurement asks about. */
export function analyseFileList(entries) {
  const { appFolder } = describeFileList(entries);
  const frameworks = new Set();
  const bundles = new Set();
  const settings = new Map();
  const english = new Set();
  const strayDylibs = [];
  const tweakFiles = [];
  let iTunesMetadata = null;
  let assetsCar = false;
  let newest = 0;
  let appleSettings = false;
  for (const entry of entries) {
    const name = entry.name.replaceAll('\\', '/');
    newest = Math.max(newest, entry.time);
    if (name === 'iTunesMetadata.plist') iTunesMetadata = { compressedSize: entry.compressedSize };
    if (!name.startsWith(appFolder) || name.endsWith('/')) continue;
    const path = name.slice(appFolder.length);
    if (path === 'Assets.car') assetsCar = true;
    const framework = path.match(/^Frameworks\/([^/]+)\.framework\//i);
    if (framework) frameworks.add(framework[1]);
    const top = path.match(/^([^/]+)\.bundle\//i);
    if (top) bundles.add(top[1]);
    const bundle = bundleOf(path);
    const file = { path, crc32: entry.crc32, size: entry.uncompressedSize, compressedSize: entry.compressedSize };
    if (isDylib(path)) {
      tweakFiles.push(file);
      if (!/^(Frameworks\/)?[^/]+$/i.test(path)) strayDylibs.push(path);
    } else if (bundle && /\.plist$/i.test(path)) {
      tweakFiles.push(file);
    }
    if (bundle) {
      const rest = path.slice(bundle[1].length + 1);
      if (rest === 'Root.plist') {
        // Settings.bundle is Apple's own way for an app to add a page to the Settings app, not a tweak's screen.
        if (bundle[2] === 'Settings') appleSettings = true;
        else settings.set(bundle[1], { crc32: entry.crc32, size: entry.uncompressedSize, compressedSize: entry.compressedSize });
      }
      if (/^(en|Base)\.lproj\/[^/]+\.strings$/i.test(rest)) english.add(bundle[1]);
    }
  }
  return {
    appFolder,
    frameworks: [...frameworks].sort(),
    strayDylibs,
    bundles: [...bundles].sort(),
    settingsBundles: [...settings].map(([path, plist]) => ({ path, english: english.has(path), ...plist })),
    // A tweak's own bundle: named like one of its libraries and holding English strings.
    ownStringBundles: [...bundles].filter((name) => english.has(`${name}.bundle`) && tweakFiles.some((f) => f.path.split('/').pop().toLowerCase() === `${name}.dylib`.toLowerCase())),
    appleSettings,
    tweakFiles,
    iTunesMetadata,
    assetsCar,
    packedAt: dosTime(newest),
  };
}

// ---- Icons and Info.plist --------------------------------------------------------

const strings = (value) => (Array.isArray(value) ? value.filter((item) => typeof item === 'string' && item !== '') : []);

/** The iPhone icon names an Info.plist gives: CFBundleIcons, else the older keys. */
export function iconFilesFrom(plist) {
  const modern = strings(plist?.CFBundleIcons?.CFBundlePrimaryIcon?.CFBundleIconFiles);
  if (modern.length) return modern;
  const older = strings(plist?.CFBundleIconFiles);
  return older.length ? older : strings([plist?.CFBundleIconFile]);
}

/** The largest loose iPhone PNG the icon names point at, and whether there is an Assets.car. */
export function iconFacts(entries, appFolder, names) {
  const wanted = new Set(names.flatMap((name) => {
    const base = name.replace(/\.png$/i, '');
    return [base, `${base}@2x`, `${base}@3x`];
  }));
  let largest = null;
  let assetsCar = false;
  for (const entry of entries) {
    if (!entry.name.startsWith(appFolder)) continue;
    const path = entry.name.slice(appFolder.length);
    if (path === 'Assets.car') assetsCar = true;
    if (path.includes('/') || !/\.png$/i.test(path) || /~ipad/i.test(path)) continue;
    if (!wanted.has(path.replace(/\.png$/i, '').replace(/~iphone$/i, ''))) continue;
    if (!largest || entry.uncompressedSize > largest.size) largest = { name: path, size: entry.uncompressedSize };
  }
  return { named: names.length > 0, largest, assetsCar };
}

function plistFacts(plist) {
  const text = (value) => (typeof value === 'string' && value.trim() !== '' ? value.trim().slice(0, 200) : null);
  const capabilities = plist.UIRequiredDeviceCapabilities;
  return {
    bundleID: text(plist.CFBundleIdentifier),
    minOSVersion: text(plist.MinimumOSVersion),
    displayName: text(plist.CFBundleDisplayName) ?? text(plist.CFBundleName),
    executable: text(plist.CFBundleExecutable),
    iconFiles: iconFilesFrom(plist),
    requiredCapabilities: Array.isArray(capabilities) ? strings(capabilities) : Object.keys(capabilities ?? {}),
    permissions: Object.keys(plist).filter((key) => /^NS.*UsageDescription$/.test(key)).sort(),
  };
}

// ---- The main program ------------------------------------------------------------

/** The start of a file from the start of its (possibly cut off) compressed data; null when it cannot be read. */
export function inflatePrefix(data, method) {
  if (method === 0) return data;
  if (method !== 8) return null;
  try {
    return inflateRawSync(data, { finishFlush: constants.Z_SYNC_FLUSH, maxOutputLength: MAX_INFLATED });
  } catch {
    return null;
  }
}

const ARM64 = 0x0100000c;
const LOAD_COMMANDS = new Set([0xc, 0x80000018, 0x8000001f, 0x20]);
const iosVersion = (value) => [value >>> 16, (value >>> 8) & 255, ...(value & 255 ? [value & 255] : [])].join('.');

/** A minimal Mach-O reader for this measurement (step 05 builds the real one). Bad input gives { unread }. */
export function readMachO(buffer) {
  if (!buffer || buffer.length < 32) return { unread: 'too short to hold a Mach-O header' };
  let sliceOffset = 0;
  let fat = false;
  const slices = [];
  const magic = buffer.readUInt32BE(0);
  if (magic === 0xcafebabe || magic === 0xcafebabf) {
    fat = true;
    const wide = magic === 0xcafebabf;
    const count = buffer.readUInt32BE(4);
    const step = wide ? 32 : 20;
    if (!count || count > 16 || 8 + count * step > buffer.length) return { unread: 'implausible fat header', fat };
    for (let i = 0; i < count; i += 1) {
      const p = 8 + i * step;
      slices.push({ cputype: buffer.readUInt32BE(p), offset: wide ? Number(buffer.readBigUInt64BE(p + 8)) : buffer.readUInt32BE(p + 8) });
    }
    sliceOffset = (slices.find((slice) => slice.cputype === ARM64) ?? slices[0]).offset;
    if (sliceOffset + 32 > buffer.length) return { unread: 'the arm64 slice starts beyond the bytes read', fat, slices, sliceOffset };
  }
  const file = buffer.subarray(sliceOffset);
  const kind = file.readUInt32LE(0);
  if (kind !== 0xfeedfacf && kind !== 0xfeedface) return { unread: 'not a Mach-O file', fat, slices, sliceOffset };
  const headerSize = kind === 0xfeedfacf ? 32 : 28;
  const count = file.readUInt32LE(16);
  const size = file.readUInt32LE(20);
  const cut = { unread: 'load commands are cut off or implausible', fat, slices, sliceOffset };
  if (count > 10000 || size > 4 * 1024 * 1024 || headerSize + size > file.length) return cut;

  const loads = [];
  let encrypted = false;
  let minOS = null;
  for (let i = 0, p = headerSize; i < count; i += 1) {
    if (p + 8 > headerSize + size) return cut;
    const command = file.readUInt32LE(p);
    const length = file.readUInt32LE(p + 4);
    if (length < 8 || p + length > headerSize + size) return cut;
    if (LOAD_COMMANDS.has(command) && length >= 12) {
      const from = file.readUInt32LE(p + 8);
      const name = from < length ? file.toString('utf8', p + from, p + length).split('\0')[0] : '';
      if (name && !/^\/(System|usr\/lib)\//.test(name) && !/(^|\/)libswift[^/]*$/i.test(name)) loads.push(name);
    } else if ((command === 0x21 || command === 0x2c) && length >= 20) {
      encrypted = file.readUInt32LE(p + 16) !== 0;
    } else if (command === 0x32 && length >= 16) {
      minOS = iosVersion(file.readUInt32LE(p + 12));
    } else if (command === 0x25 && length >= 12) {
      minOS = iosVersion(file.readUInt32LE(p + 8));
    }
    p += length;
  }
  return { fat, slices, sliceOffset, headerEnd: sliceOffset + headerSize + size, loads, encrypted, minOS };
}

/** The fewest compressed bytes that give the header and all load commands; null when `compressed` is not enough. */
export function compressedBytesForHeaders(compressed, method) {
  const whole = readMachO(inflatePrefix(compressed, method));
  if (whole.unread) return null;
  if (method === 0) return whole.headerEnd;
  let low = 0;
  let high = compressed.length;
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if (readMachO(inflatePrefix(compressed.subarray(0, middle), method)).unread) low = middle;
    else high = middle;
  }
  return high;
}

// ---- Network -----------------------------------------------------------------

/**
 * One request at a time, `delayMs` apart per host. A host that answers 403, 429 or 503 is not asked again.
 * A range request answered with anything but 206 is dropped unread, so no whole IPA is ever downloaded.
 */
export function createPoliteClient({ fetch, userAgent, delayMs, timeoutMs, clock }) {
  const lastStart = new Map();
  const refused = new Set();
  let chain = Promise.resolve();

  async function send(url, { method = 'GET', range } = {}) {
    const host = hostKey(url);
    if (refused.has(host)) throw new Error(`${host} refused an earlier request and is not asked again.`);
    const wait = (lastStart.get(host) ?? -Infinity) + delayMs - clock.now();
    if (wait > 0) await clock.sleep(wait);
    lastStart.set(host, clock.now());
    const headers = { 'user-agent': userAgent, 'accept-encoding': 'identity' };
    if (range) headers.range = `bytes=${range.start}-${range.end}`;
    const started = performance.now();
    const response = await fetch(url, { method, headers, redirect: 'follow', signal: AbortSignal.timeout(timeoutMs) });
    const drop = async (message) => {
      await response.body?.cancel().catch(() => {});
      throw new Error(message);
    };
    if (SLOW_DOWN.includes(response.status)) {
      refused.add(host);
      await drop(`${host} answered ${response.status}.`);
    }
    if (range && response.status === 200) await drop('The host ignores range requests; the file is not downloaded.');
    if (range ? response.status !== 206 : !response.ok) await drop(`HTTP ${response.status}`);
    const chunks = [];
    let total = 0;
    if (method !== 'HEAD') {
      const limit = range ? range.end - range.start + 1 : 0;
      for await (const chunk of response.body ?? []) {
        total += chunk.length;
        if (total > limit) await drop('The host sent more bytes than asked for.');
        chunks.push(chunk);
      }
    } else {
      await response.body?.cancel().catch(() => {});
    }
    return { headers: response.headers, data: Buffer.concat(chunks), ms: performance.now() - started };
  }

  return {
    request(url, options) {
      const result = chain.then(() => send(url, options));
      chain = result.catch(() => {});
      return result;
    },
  };
}

/** What one IPA's saved bytes hold: the file list, Info.plist, the icon and the main program. */
export function analyse({ centralDirectory, plistBytes, programBytes }) {
  const entries = listEntries(centralDirectory);
  const described = describeFileList(entries);
  const files = analyseFileList(entries);
  let plist = null;
  if (plistBytes) {
    try {
      plist = plistFacts(parsePlist(plistBytes));
    } catch {
      plist = null;
    }
  }
  const icon = iconFacts(entries, files.appFolder, plist?.iconFiles ?? []);
  let program = null;
  const main = plist?.executable ? entries.find((entry) => entry.name === `${files.appFolder}${plist.executable}`) : null;
  if (main) {
    program = { method: main.method, compressedSize: main.compressedSize, uncompressedSize: main.uncompressedSize };
    if (programBytes) {
      program.mach = readMachO(inflatePrefix(programBytes, main.method));
      program.bytesNeeded = compressedBytesForHeaders(programBytes, main.method);
      program.complete = programBytes.length >= main.compressedSize;
    }
  }
  return { files, plist, icon, program, extensions: described.extensions, libraries: described.libraries, entryCount: entries.length };
}

/** Reads one IPA as today (size, tail, file list, Info.plist) and, with `withMain`, the start of its main program. */
export async function readSample(url, { client, withMain = false }) {
  const requests = { base: 0, main: 0 };
  const bytes = { base: 0, main: 0 };
  const ms = { base: 0, main: 0 };
  let phase = 'base';
  const get = async (options) => {
    const answer = await client.request(url, options);
    requests[phase] += 1;
    bytes[phase] += answer.data.length;
    ms[phase] += answer.ms;
    return answer;
  };
  const range = async (start, end) => {
    const { data } = await get({ range: { start, end } });
    if (data.length !== end - start + 1) throw new Error(`Got ${data.length} of ${end - start + 1} bytes.`);
    return data;
  };

  const head = await get({ method: 'HEAD' });
  const size = Number(head.headers.get('content-length'));
  if (!Number.isSafeInteger(size) || size < 22) throw new Error('The host did not report the file size.');
  const lastModified = head.headers.get('last-modified');

  const tailStart = Math.max(0, size - TAIL_BYTES);
  const tail = await range(tailStart, size - 1);
  const directory = findCentralDirectory(tail, size);
  if (directory.size > MAX_CENTRAL_DIRECTORY) throw new Error('The zip file list is implausibly large.');
  let centralDirectory = directory.offset >= tailStart
    ? tail.subarray(directory.offset - tailStart, directory.offset - tailStart + directory.size)
    : await range(directory.offset, directory.offset + directory.size - 1);
  centralDirectory = centralDirectory.subarray(parseCentralDirectoryLenient(centralDirectory, directory.count).shift);
  const entries = listEntries(centralDirectory);
  const { infoPlist } = describeFileList(entries);

  let plistBytes = null;
  if ((infoPlist.method === 0 || infoPlist.method === 8) && infoPlist.compressedSize <= MAX_INFO_PLIST) {
    let { start, end } = localFileRange(infoPlist);
    let local = await range(start, Math.min(end, size - 1));
    const found = local.readUInt32LE(0) === 0x04034b50 ? 0 : findLocalHeader(local, infoPlist.name);
    if (found >= 0) {
      start += found;
      local = local.subarray(found);
      try {
        plistBytes = readLocalFile(local, infoPlist, { maxBytes: MAX_INFO_PLIST });
      } catch (error) {
        if (!(error instanceof ZipNeedMoreError) || start + error.needed > size) throw error;
        plistBytes = readLocalFile(await range(start, start + error.needed - 1), infoPlist, { maxBytes: MAX_INFO_PLIST });
      }
    }
  }

  let programBytes = null;
  const { plist, files } = analyse({ centralDirectory, plistBytes });
  const main = plist?.executable ? entries.find((entry) => entry.name === `${files.appFolder}${plist.executable}`) : null;
  if (withMain && main && (main.method === 0 || main.method === 8)) {
    phase = 'main';
    const wanted = Math.min(main.compressedSize, MAIN_CAP);
    const { start, end } = localFileRange({ ...main, compressedSize: wanted });
    const local = await range(start, Math.min(end, size - 1));
    if (local.readUInt32LE(0) === 0x04034b50) {
      const from = 30 + local.readUInt16LE(26) + local.readUInt16LE(28);
      programBytes = local.subarray(from, from + wanted);
    }
  }

  const raw = { centralDirectory, plistBytes, programBytes };
  return { url, size, lastModified, requests, bytes, ms, raw, ...analyse(raw) };
}

// ---- The report ----------------------------------------------------------------

/** Framework names that are plainly ordinary SDKs. The rest of the list was read by hand. */
const SDK_FRAMEWORK = /^(Firebase|FBL|FBSDK|FBAEM|Facebook|Google|GTM|GoogleUtilities|nanopb|Promises|FBLPromises|Alamofire|AFNetworking|SDWebImage|Kingfisher|Lottie|Realm|Sentry|Adjust|AppsFlyer|Amplitude|Mixpanel|Branch|Braintree|Stripe|PayPal|OneSignal|Crashlytics|Fabric|AppLovin|UnityAds|UnityFramework|IronSource|Vungle|InMobi|Mapbox|hermes|React|Flutter|App\.framework|OpenSSL|libwebp|WebP|ffmpeg|FFmpeg|libav|libsw|Snap|SC[A-Z]|OMSDK|DTCoreText|Protobuf|SwiftProtobuf|Starscream|RxSwift|RxCocoa|RxRelay|SnapKit|Moya|YYKit|Masonry|FLAnimatedImage|GCDWebServer|SSZipArchive|ZipArchive|Reachability|KeychainAccess|SQLite|sqlcipher|FMDB|Charts|Toast|MBProgressHUD|SVProgressHUD|IQKeyboard)/i;
/** Frameworks a tweak or a signing tool injects. */
const INJECTED_FRAMEWORK = /^(CydiaSubstrate|Substrate|SubstrateLoader|ElleKit|Cephei|CepheiUI|CepheiPrefs|Alderis|AltList|RocketBootstrap|libhooker|Orion|FLEX)$/i;
/** Tweaks shipped as frameworks, found by reading the sample's framework names by hand. */
const TWEAK_FRAMEWORK = /^(iGameGod)$/i;

const mean = (values) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0);
const percentile = (values, p) => (values.length ? [...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor((p / 100) * values.length))] : 0);
const kB = (n) => `${(n / 1000).toFixed(n < 10000 ? 1 : 0)} kB`;
const MB = (n) => `${(n / 1e6).toFixed(n < 1e7 ? 2 : 0)} MB`;
const GB = (n) => `${(n / 1e9).toFixed(1)} GB`;
const num = (n) => Math.round(n).toLocaleString('en-US');

const table = (head, rows) => [`| ${head.join(' | ')} |`, `| ${head.map(() => '---').join(' | ')} |`, ...rows.map((row) => `| ${row.join(' | ')} |`)].join('\n');

function tally(items) {
  const counts = new Map();
  for (const item of items) counts.set(item, (counts.get(item) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

/** The version 2 record this IPA would get, for its size on disk. `main` and `appStore` are stand-ins of typical size. */
function recordSizes(v1, read, typicalMain) {
  const appStore = read.files.iTunesMetadata
    ? { itemId: 878783582, softwareVersionBundleId: read.plist?.bundleID ?? '', itemName: `${read.plist?.displayName ?? ''} - Example Subtitle`, artistName: 'Example Developer, Inc.', artistId: 123456789, genre: 'Photo & Video', genreId: 6008, subgenres: [{ genreId: 6005, genre: 'Social Networking' }], releaseDate: '2012-03-01T08:00:00Z' }
    : null;
  const size = (tweakFiles) => Buffer.byteLength(JSON.stringify({
    ...v1,
    factsVersion: 2,
    frameworks: read.files.frameworks,
    bundles: read.files.bundles,
    tweakFiles: tweakFiles.map(({ path, crc32, size: bytes }) => ({ path, crc32, size: bytes })),
    hasITunesMetadata: Boolean(read.files.iTunesMetadata),
    packedAt: read.files.packedAt,
    lastModified: read.lastModified,
    displayName: read.plist?.displayName ?? null,
    executable: read.plist?.executable ?? null,
    iconFiles: read.plist?.iconFiles ?? [],
    requiredCapabilities: read.plist?.requiredCapabilities ?? [],
    permissions: read.plist?.permissions ?? [],
    main: typicalMain,
    appStore,
  })) - Buffer.byteLength(JSON.stringify(v1));
  const all = read.files.tweakFiles;
  return {
    asSpecified: size(all),
    noInfoOrLanguagePlists: size(all.filter((f) => !/(^|\/)Info\.plist$|\.lproj\//.test(f.path))),
    dylibsAndRootPlists: size(all.filter((f) => /\.dylib$/i.test(f.path) || /\.bundle\/Root\.plist$/.test(f.path))),
  };
}

/** The report, from what was read (each with its cell's weight) and the whole facts store. */
export function renderReport({ reads, failures, records, config }) {
  const out = [];
  const ok = [...records.values()].filter((r) => r.status === STATUS.OK);
  const total = ok.length;
  const weights = reads.reduce((n, r) => n + r.weight, 0);
  const share = (predicate) => reads.filter(predicate).reduce((n, r) => n + r.weight, 0) / weights;
  const population = (value) => (reads.reduce((n, r) => n + r.weight * value(r), 0) / weights) * total;
  const count = (predicate) => `${reads.filter(predicate).length} of ${reads.length} (about ${Math.round(share(predicate) * 100)}% of all builds)`;
  const tweaked = reads.filter((r) => r.tweaked);
  const handful = reads.filter((r) => r.program?.mach);

  out.push('# Sample: what IPAs contain (ipa-reread 02)', '');
  out.push(`${reads.length} IPAs read (${tweaked.length} tweaked), ${failures.length} failed reads. Facts store: ${num(records.size)} records, ${num(total)} ok. "of all builds" weights each cell (Source group × tweaked) back to its real size; with ${reads.length} reads these are rough (±10 points or more).`, '');
  out.push(table(['Source group', 'read', 'tweaked', 'iTunesMetadata', 'host'], tally(reads.map((r) => r.group)).map(([group, n]) => {
    const mine = reads.filter((r) => r.group === group);
    return [group, n, mine.filter((r) => r.tweaked).length, mine.filter((r) => r.files.iTunesMetadata).length, [...new Set(mine.map((r) => hostKey(r.url)))].join(', ')];
  })), '');

  out.push('## Frameworks', '');
  const names = tally(reads.flatMap((r) => r.files.frameworks));
  const injected = (r) => r.files.frameworks.some((f) => INJECTED_FRAMEWORK.test(f));
  out.push(`- Builds with a \`Frameworks/*.framework\`: ${count((r) => r.files.frameworks.length > 0)}.`);
  out.push(`- Builds with an injected one (Substrate, Cephei and the like): ${count(injected)}.`);
  out.push(`- Builds with a tweak shipped as a framework (iGameGod, the only one found by reading the names): ${count((r) => r.files.frameworks.some((f) => TWEAK_FRAMEWORK.test(f)))}. Every other name is an SDK or the app's own code.`);
  out.push(`- Framework names per build: median ${percentile(reads.map((r) => r.files.frameworks.length), 50)}, max ${Math.max(0, ...reads.map((r) => r.files.frameworks.length))}. Distinct names in the sample: ${names.length}.`, '');
  out.push(table(['framework', 'builds', 'tweaked builds', 'kind'], names.map(([name, n]) => [name, n, tweaked.filter((r) => r.files.frameworks.includes(name)).length, TWEAK_FRAMEWORK.test(name) ? 'tweak' : INJECTED_FRAMEWORK.test(name) ? 'injected' : SDK_FRAMEWORK.test(name) ? 'SDK' : ''])), '');

  out.push('## Libraries outside the two folders read today', '');
  out.push(`- Builds with a \`.dylib\` outside the app folder and \`Frameworks/\`: ${count((r) => r.files.strayDylibs.length > 0)}.`);
  out.push(...tally(reads.flatMap((r) => r.files.strayDylibs)).map(([path, n]) => `  - \`${path}\` (${n})`), '');

  out.push('## Bundles', '');
  out.push(`- Builds with a \`*.bundle\` in the app folder: ${count((r) => r.files.bundles.length > 0)}.`);
  out.push(`- Builds with Apple's own \`Settings.bundle\` (not a tweak's screen, left out below): ${count((r) => r.files.appleSettings)}.`);
  out.push(`- Builds with a bundle holding \`Root.plist\`: ${count((r) => r.files.settingsBundles.length > 0)}; with English \`.strings\` in it: ${count((r) => r.files.settingsBundles.some((b) => b.english))}.`);
  out.push(`- Tweaked builds with such a bundle: ${tweaked.filter((r) => r.files.settingsBundles.length).length} of ${tweaked.length}.`);
  out.push(`- Builds with a bundle named after an injected \`.dylib\`, with English \`.strings\` but no \`Root.plist\` (settings built in code): ${count((r) => r.files.ownStringBundles.some((b) => !r.files.settingsBundles.some((s) => s.path === `${b}.bundle`)))}.`);
  out.push(table(['settings bundle', 'builds', 'English strings'], tally(reads.flatMap((r) => r.files.settingsBundles.map((b) => b.path))).map(([path, n]) => [path, n, reads.some((r) => r.files.settingsBundles.some((b) => b.path === path && b.english)) ? 'yes' : 'no'])), '');

  out.push('## iTunesMetadata.plist at the root', '', `- ${count((r) => r.files.iTunesMetadata)}. It was never downloaded.`, '');

  const appCount = new Set(ok.map((r) => r.bundleID).filter(Boolean)).size;
  const withIcon = reads.filter((r) => r.icon.largest);
  const sizes = withIcon.map((r) => r.icon.largest.size);
  const weighted = (list) => list.reduce((n, r) => n + r.weight * r.icon.largest.size, 0) / (list.reduce((n, r) => n + r.weight, 0) || 1);
  const modest = withIcon.filter((r) => r.icon.largest.size <= 200_000);
  out.push('## Icons', '');
  out.push(`- \`Info.plist\` names an icon file that exists as a loose PNG: ${count((r) => r.icon.largest)}.`);
  out.push(`- No loose PNG, only \`Assets.car\`: ${count((r) => !r.icon.largest && r.icon.assetsCar)}. Neither: ${count((r) => !r.icon.largest && !r.icon.assetsCar)}.`);
  out.push(`- Largest iPhone PNG, as stored in the zip before conversion: median ${kB(percentile(sizes, 50))}, mean ${kB(weighted(withIcon))} weighted, 90th percentile ${kB(percentile(sizes, 90))}, max ${kB(Math.max(0, ...sizes))}.`);
  out.push(`- For ${num(appCount)} Apps (real bundle IDs): about ${num(appCount * share((r) => r.icon.largest))} icons, ${MB(appCount * share((r) => r.icon.largest) * weighted(withIcon))}.`);
  out.push(`- ${withIcon.length - modest.length} of the sample's icons are over 200 kB. Without such icons the total is ${MB(appCount * share((r) => r.icon.largest && r.icon.largest.size <= 200_000) * weighted(modest))}.`, '');

  const programs = reads.filter((r) => r.program);
  const compressed = programs.map((r) => r.program.compressedSize);
  out.push('## Main program', '');
  out.push(`- Compression method: ${tally(programs.map((r) => ({ 0: 'stored', 8: 'deflate' })[r.program.method] ?? `method ${r.program.method}`)).map(([m, n]) => `${m} ${n}`).join(', ')}. Not found: ${reads.length - programs.length}.`);
  out.push(`- Compressed size: median ${MB(percentile(compressed, 50))}, 90th percentile ${MB(percentile(compressed, 90))}, max ${MB(Math.max(0, ...compressed))}. Under ${MAIN_CAP / 1024} KB: ${compressed.filter((n) => n < MAIN_CAP).length}.`);
  out.push(`- Handful read (${handful.length}): fat ${handful.filter((r) => r.program.mach.fat).length}.`, '');
  out.push(table(['Source group', 'minOS (plist)', 'compressed', 'fat', 'arm64 slice at', 'compressed bytes needed', 'loads kept', 'encrypted', 'minOS (program)'], handful.map((r) => [
    r.group, r.plist.minOSVersion ?? '?', MB(r.program.compressedSize), r.program.mach.fat ? `yes (${r.program.mach.slices.length})` : 'no',
    r.program.mach.sliceOffset ?? '-', r.program.bytesNeeded === null ? r.program.mach.unread : num(r.program.bytesNeeded),
    r.program.mach.loads?.length ?? '-', r.program.mach.encrypted ?? '-', r.program.mach.minOS ?? '-',
  ])), '');

  out.push('## Tweak files', '');
  const files = (kind) => reads.flatMap((r) => r.files.tweakFiles.filter(kind).map((f) => ({ ...f, read: r })));
  const distinct = (list) => new Map(list.map((f) => [`${f.crc32}:${f.size}`, f]));
  const kinds = [['.dylib', (f) => /\.dylib$/i.test(f.path)], ['Root.plist', (f) => /\.bundle\/Root\.plist$/.test(f.path)], ['Info.plist in a bundle', (f) => /\.bundle\/Info\.plist$/.test(f.path)], ['language plist', (f) => /\.lproj\/[^/]+\.plist$/i.test(f.path)], ['other bundle plist', (f) => /\.plist$/.test(f.path) && !/(^|\/)(Root|Info)\.plist$|\.lproj\//.test(f.path)]];
  out.push(table(['kind', 'files in sample', 'distinct (CRC32, size)', 'per build, weighted', 'compressed, all distinct', 'mean compressed'], kinds.map(([name, kind]) => {
    const all = files(kind);
    const unique = [...distinct(all).values()];
    return [name, all.length, unique.length, (population((r) => r.files.tweakFiles.filter(kind).length) / total).toFixed(1), MB(unique.reduce((n, f) => n + f.compressedSize, 0)), kB(mean(unique.map((f) => f.compressedSize)))];
  })), '');

  // The facts store already names the libraries of every build, so how often one could repeat is known.
  const named = new Set();
  const nameApp = new Set();
  const nameAppVersion = new Set();
  const appsByName = new Map();
  let occurrences = 0;
  for (const record of ok) {
    for (const library of record.libraries ?? []) {
      const name = library.toLowerCase();
      occurrences += 1;
      named.add(name);
      nameApp.add(`${name}\n${record.bundleID}`);
      nameAppVersion.add(`${name}\n${record.bundleID}\n${record.version}`);
      if (!appsByName.has(name)) appsByName.set(name, new Set());
      appsByName.get(name).add(record.bundleID);
    }
  }
  const dylibs = [...distinct(files(kinds[0][1])).values()];
  // A name many Apps share is a helper or a patch with few builds of its own, so it adds next to nothing.
  const widelyShared = new Set([...appsByName].filter(([, apps]) => apps.size >= 20).map(([name]) => name));
  const ownTweaks = [...nameAppVersion].filter((key) => !widelyShared.has(key.split('\n')[0])).length + widelyShared.size;
  const meanDylib = mean(dylibs.map((f) => f.compressedSize));
  out.push('Population proxies from the facts store (libraries in the two folders, all ok records):', '');
  out.push(table(['count', 'files', `download at ${kB(meanDylib)} each`], [
    ['every library in every build', num(occurrences), GB(occurrences * meanDylib)],
    ['distinct (name, App, app version)', num(nameAppVersion.size), GB(nameAppVersion.size * meanDylib)],
    ['the same, with each name in 20 or more Apps counted once (likely upper end)', num(ownTweaks), GB(ownTweaks * meanDylib)],
    ['distinct (name, App) (likely lower end)', num(nameApp.size), GB(nameApp.size * meanDylib)],
    ['distinct names', num(named.size), MB(named.size * meanDylib)],
  ]), '');

  out.push('## File names with many contents (maker patches, step 20)', '');
  const byName = new Map();
  for (const f of files(kinds[0][1])) {
    const name = f.path.split('/').pop().toLowerCase();
    if (!byName.has(name)) byName.set(name, []);
    byName.get(name).push(f);
  }
  out.push(table(['file name', 'in sample builds', 'Apps in sample', 'distinct contents', 'sizes', 'Apps in facts store', 'ignored for Fingerprint'], [...byName].filter(([, list]) => list.length > 2).sort((a, b) => b[1].length - a[1].length).map(([name, list]) => [
    name, list.length, new Set(list.map((f) => f.read.plist?.bundleID)).size, distinct(list).size,
    `${kB(Math.min(...list.map((f) => f.size)))}–${kB(Math.max(...list.map((f) => f.size)))}`,
    appsByName.get(name)?.size ?? 0, config.ignoredLibraries.includes(normalizeLibraryName(name)) ? 'yes' : '',
  ])), '');
  const wide = [...appsByName].filter(([, apps]) => apps.size >= 20).sort((a, b) => b[1].size - a[1].size);
  out.push(`Names in 20 or more Apps (the only ones a 20/20 rule can catch): ${wide.length}. ${wide.slice(0, 40).map(([name, apps]) => `\`${name}\` ${apps.size}`).join(', ')}${wide.length > 40 ? ', …' : ''}`, '');

  out.push('## Facts store size', '');
  const typicalMain = { loads: handful.map((r) => r.program.mach.loads ?? []).sort((a, b) => a.length - b.length)[Math.floor(handful.length / 2)] ?? [], encrypted: false, minOS: '14.0' };
  const meanLoads = mean(handful.map((r) => Buffer.byteLength(JSON.stringify(r.program.mach.loads ?? []))));
  const measured = reads.map((r) => ({ weight: r.weight, sizes: recordSizes(records.get(r.url), r, typicalMain) }));
  const grow = (key) => (measured.reduce((n, m) => n + m.weight * m.sizes[key], 0) / weights) * total;
  const bytesOfField = new Map();
  for (const r of reads) {
    const files = r.files;
    const fields = { frameworks: files.frameworks, bundles: files.bundles, tweakFiles: files.tweakFiles.map(({ path, crc32, size }) => ({ path, crc32, size })), permissions: r.plist?.permissions ?? [], 'main.loads': typicalMain.loads };
    for (const [field, value] of Object.entries(fields)) bytesOfField.set(field, (bytesOfField.get(field) ?? 0) + (r.weight * Buffer.byteLength(JSON.stringify(value))) / weights);
  }
  const current = [...records.values()].reduce((n, r) => n + Buffer.byteLength(JSON.stringify(r)) + 1, 0);
  out.push(`Today ${MB(current)} (${num(current / records.size)} bytes a record). \`main.loads\` averages ${num(meanLoads)} bytes in the handful.`, '');
  out.push(`Largest fields, bytes a record (tweakFiles as specified): ${[...bytesOfField].sort((a, b) => b[1] - a[1]).map(([field, n]) => `${field} ${num(n)}`).join(', ')}. GitHub refuses a file over 100 MiB (${MB(100 * 1024 * 1024)}).`, '');
  out.push(table(['tweakFiles keeps', 'added', 'store becomes'], [['as specified: every .dylib and every bundle .plist', 'asSpecified'], ['without bundle Info.plist and *.lproj plists', 'noInfoOrLanguagePlists'], ['only .dylib and Root.plist', 'dylibsAndRootPlists']].map(([name, key]) => [name, MB(grow(key)), MB(current + grow(key))])), '');

  out.push('## The full re-read', '');
  const extraRequests = (r) => (r.program ? 1 : 0) + (r.files.iTunesMetadata ? 1 : 0);
  const mainBytes = (r) => (r.program ? Math.min(r.program.compressedSize, MAIN_CAP) + 1100 : 0);
  const itunesBytes = (r) => (r.files.iTunesMetadata ? r.files.iTunesMetadata.compressedSize + 1100 : 0);
  const perIpa = (value) => population(value) / total;
  const smallCap = 32 * 1024;
  const smallMainBytes = (r) => (r.program ? Math.min(r.program.compressedSize, smallCap) + 1100 : 0);
  out.push(table(['per IPA, weighted', 'requests', 'bytes'], [
    ['today (HEAD, tail, file list, Info.plist)', perIpa((r) => r.requests.base).toFixed(2), kB(perIpa((r) => r.bytes.base))],
    ['added: main program, 256 KB cap', perIpa((r) => (r.program ? 1 : 0)).toFixed(2), kB(perIpa(mainBytes))],
    ['added: iTunesMetadata.plist', share((r) => r.files.iTunesMetadata).toFixed(2), kB(perIpa(itunesBytes))],
    ['version 2 total', perIpa((r) => r.requests.base + extraRequests(r)).toFixed(2), kB(perIpa((r) => r.bytes.base + mainBytes(r) + itunesBytes(r)))],
    ['version 2 total with a 32 KB cap instead', perIpa((r) => r.requests.base + extraRequests(r)).toFixed(2), kB(perIpa((r) => r.bytes.base + smallMainBytes(r) + itunesBytes(r)))],
  ]), '');
  out.push(`Over ${num(total)} IPAs: **${num(population(extraRequests))} extra requests** and **${GB(population((r) => mainBytes(r) + itunesBytes(r)))} extra** (${GB(population((r) => r.bytes.base + mainBytes(r) + itunesBytes(r)))} in all). With a 32 KB cap: ${GB(population((r) => smallMainBytes(r) + itunesBytes(r)))} extra (${GB(population((r) => r.bytes.base + smallMainBytes(r) + itunesBytes(r)))} in all).`, '');

  // Time, from this run's own latencies (one request at a time) at the pipeline's concurrency and pacing.
  const host = (url) => hostKey(url);
  const hostCount = tally(ok.map((r) => host(r.url)));
  const latency = mean(reads.map((r) => (r.ms.base + r.ms.main) / (r.requests.base + r.requests.main)));
  const rows = hostCount.filter(([, n]) => n > 100).map(([name, n]) => {
    const mine = reads.filter((r) => host(r.url) === name);
    const request = mine.length ? mine.reduce((a, r) => a + r.ms.base, 0) / mine.reduce((a, r) => a + r.requests.base, 0) : latency;
    const mains = mine.filter((r) => r.requests.main);
    const main = mains.length ? mean(mains.map((r) => r.ms.main)) : request * 2;
    const extra = share((r) => r.files.iTunesMetadata);
    const before = mine.length ? mean(mine.map((r) => r.ms.base)) : request * 3.3;
    const seconds = (before + main + extra * request) / 1000;
    const concurrency = config.ipaReads.concurrency[name] ?? config.ipaReads.concurrency.default;
    const rate = Math.min(concurrency / seconds, 1000 / config.ipaReads.delayMs);
    return { name, n, seconds, before: before / 1000, concurrency, hours: n / rate / 3600, reads: mine.length };
  });
  out.push(table(['host', 'IPAs', 'sample reads', 's per IPA today', 's per IPA v2', 'concurrency', 'hours'], rows.map((r) => [r.name, num(r.n), r.reads, r.before.toFixed(1), r.seconds.toFixed(1), r.concurrency, r.hours.toFixed(1)])), '');
  const ratio = perIpa((r) => r.requests.base + extraRequests(r)) / perIpa((r) => r.requests.base);
  out.push(`- Hosts run side by side, so the run takes as long as its slowest host: about **${Math.max(...rows.map((r) => r.hours)).toFixed(1)} h** by these latencies.`);
  out.push(`- By the first seed (about 9 h for the same IPAs), scaled by requests per IPA (×${ratio.toFixed(2)}): about **${(9 * ratio).toFixed(0)} h**.`);
  out.push('- Neither includes the separate passes (steps 13–16) or host backoff.', '');
  if (failures.length) out.push('## Failed reads', '', ...failures.map((f) => `- ${f.group}, ${hostKey(f.url)}: ${f.reason}`), '');
  return `${out.join('\n')}\n`;
}

// ---- Running it ------------------------------------------------------------------

/** Facts key → Source slug, from the published Source Files on `origin/publish`. */
function publishedSources(root) {
  const git = (args, input) => execFileSync('git', args, { cwd: root, input, maxBuffer: 1024 * 1024 * 1024 });
  const listed = git(['ls-tree', '-r', 'origin/publish', 'site/sources']).toString('utf8').split('\n').filter(Boolean);
  const files = listed.map((line) => ({ id: line.split(/\s+/)[2], slug: line.split('\t')[1].replace(/^.*\/|\.json$/g, '') }));
  const output = git(['cat-file', '--batch'], files.map((f) => f.id).join('\n'));
  const bySlug = new Map();
  let p = 0;
  for (const { slug } of files) {
    const headerEnd = output.indexOf(10, p);
    const length = Number(output.toString('utf8', p, headerEnd).split(' ')[2]);
    const source = JSON.parse(output.toString('utf8', headerEnd + 1, headerEnd + 1 + length));
    for (const app of source.apps) for (const version of app.versions) bySlug.set(factsKey(version.downloadURL), slug);
    p = headerEnd + 1 + length + 1;
  }
  return bySlug;
}

async function main() {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const { values } = parseArgs({ options: { facts: { type: 'string' }, size: { type: 'string', default: '50' }, main: { type: 'string', default: '10' }, 'report-only': { type: 'boolean', default: false } } });
  const config = await loadConfig();
  const folder = join(root, '.cache', 'sample');
  const rawFolder = join(folder, 'raw');
  mkdirSync(rawFolder, { recursive: true });
  const factsFile = values.facts ?? join(folder, 'ipa-facts'); // a store folder, or one file
  const records = readFacts(factsFile);
  if (!records.size) throw new Error(`No facts in ${factsFile}. Copy them first: git -c core.autocrlf=false archive --prefix=ipa-facts/ origin/publish:_state/ipa-facts | tar -x -C .cache/sample`);

  const resultsFile = join(folder, 'results.json');
  const results = existsSync(resultsFile) ? JSON.parse(readFileSync(resultsFile, 'utf8')) : { reads: [], failures: [] };

  if (!values['report-only']) {
    const slugs = publishedSources(root);
    const published = [...records.values()].filter((r) => r.status === STATUS.OK && slugs.has(factsKey(r.url)));
    const biggest = new Set(tally(published.map((r) => slugs.get(factsKey(r.url)))).slice(0, 12).map(([slug]) => slug));
    const population = published.map((record) => {
      const slug = slugs.get(factsKey(record.url));
      return { url: record.url, group: biggest.has(slug) ? slug : 'other', tweaked: fingerprintOf(record, config.ignoredLibraries).libraries.length > 0, minOS: parseFloat(record.minOSVersion) || 99 };
    });
    const cells = pickSample(population, { size: Number(values.size), tweakedShare: 0.75, seed: 2 });
    // The handful for the main program: half the oldest iOS targets (likely fat), half spread over the rest.
    const picks = cells.flatMap((cell) => cell.order.slice(0, cell.take)).sort((a, b) => a.minOS - b.minOS);
    const half = Math.ceil(Number(values.main) / 2);
    const rest = picks.slice(half);
    const handful = new Set([...picks.slice(0, half), ...Array.from({ length: Number(values.main) - half }, (_, i) => rest[Math.floor((i * rest.length) / (Number(values.main) - half))])].map((p) => p.url));

    const client = createPoliteClient({ fetch: globalThis.fetch, userAgent: config.ipaReads.userAgent, delayMs: config.ipaReads.delayMs, timeoutMs: config.ipaReads.timeoutMs, clock: { now: () => Date.now(), sleep: (ms) => new Promise((done) => setTimeout(done, ms)) } });
    const done = new Set([...results.reads, ...results.failures].map((r) => r.url));
    for (const cell of cells) {
      let got = 0;
      let failed = 0;
      for (const item of cell.order) {
        if (got >= cell.take || failed > 2) break;
        if (done.has(item.url)) {
          if (results.reads.some((r) => r.url === item.url)) got += 1;
          else failed += 1;
          continue;
        }
        try {
          const read = await readSample(item.url, { client, withMain: handful.has(item.url) });
          const id = String(results.reads.length).padStart(3, '0');
          const save = (suffix, data) => data && writeFileSync(join(rawFolder, `${id}.${suffix}`), data);
          save('cd', read.raw.centralDirectory);
          save('plist', read.raw.plistBytes);
          save('main', read.raw.programBytes);
          const { url, size, lastModified, requests, bytes, ms } = read;
          results.reads.push({ id, url, group: item.group, tweaked: item.tweaked, size, lastModified, requests, bytes, ms });
          got += 1;
          console.log(`${results.reads.length} ${item.group} ${hostKey(item.url)} ${requests.base + requests.main} requests, ${kB(bytes.base + bytes.main)}`);
        } catch (error) {
          failed += 1;
          results.failures.push({ url: item.url, group: item.group, tweaked: item.tweaked, reason: error.cause?.code ?? error.message });
          console.log(`failed ${item.group} ${hostKey(item.url)}: ${error.cause?.code ?? error.message}`);
        }
        writeFileSync(resultsFile, JSON.stringify({ ...results, cells: cells.map(({ group, tweaked, population: size }) => ({ group, tweaked, population: size })) }, null, 1));
      }
    }
    results.cells = cells.map(({ group, tweaked, population: size }) => ({ group, tweaked, population: size }));
    writeFileSync(resultsFile, JSON.stringify(results, null, 1));
  }

  const bytesOf = (file) => (existsSync(file) ? readFileSync(file) : null);
  const reads = results.reads.map((read) => {
    const cell = results.cells.find((c) => c.group === read.group && c.tweaked === read.tweaked);
    const inCell = results.reads.filter((r) => r.group === read.group && r.tweaked === read.tweaked).length;
    const raw = (suffix) => bytesOf(join(rawFolder, `${read.id}.${suffix}`));
    return { ...read, weight: cell.population / inCell, ...analyse({ centralDirectory: raw('cd'), plistBytes: raw('plist'), programBytes: raw('main') }) };
  });
  const report = join(root, '.cache', 'sample-report.md');
  writeFileSync(report, renderReport({ reads, failures: results.failures, records, config }));
  console.log(`Wrote ${report}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();

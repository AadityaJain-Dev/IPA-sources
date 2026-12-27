// Reads the header and load commands of a Mach-O program or tweak dylib from the start of the file. No dependencies.
// The bytes are third-party: every count, size and offset is checked, bad input is reported and never thrown,
// and nothing is executed.

const MAGIC_32 = 0xfeedface; // little-endian on disk, as every iOS program is
const MAGIC_64 = 0xfeedfacf;
const FAT_MAGIC = 0xcafebabe; // the fat header is big-endian
const FAT_MAGIC_64 = 0xcafebabf;
const CPU_ARM64 = 0x0100000c;

const LOAD_COMMANDS = new Set([0x0c, 0x80000018, 0x8000001f, 0x20]); // load, weak, re-export, lazy
const ID_DYLIB = 0x0d;
const ENCRYPTION_INFO = new Set([0x21, 0x2c]); // 32-bit, 64-bit
const BUILD_VERSION = 0x32;
const VERSION_MIN_IPHONEOS = 0x25;

const MAX_BYTES = 1024 * 1024;
const MAX_SLICES = 32;
const MAX_COMMANDS = 4096;
const MAX_LOADS = 1024;
const MAX_NAME_BYTES = 1024;

// Libraries every build loads, which say nothing about it.
const SYSTEM_LIBRARY = /^\/(?:System|usr\/lib)\/|(?:^|\/)libswift[^/]*$/i;

const unread = (reason) => ({ unread: reason });

/**
 * `buffer` is the start of the file and may be cut short; only its first `maxBytes` bytes are looked at.
 * Returns { loads, installName, encrypted, minOS } or { unread: reason }. A fat (universal) file is read
 * from its arm64 slice, else its first, and the result then also has `sliceOffset`: where that slice
 * starts, so a caller told `unread` knows how far to read.
 */
export function parseMachO(buffer, { maxBytes = MAX_BYTES } = {}) {
  const data = buffer.subarray(0, maxBytes);
  if (data.length < 8) return unread('the file is cut short');
  const magic = data.readUInt32BE(0);
  if (magic !== FAT_MAGIC && magic !== FAT_MAGIC_64) return parseThin(data);

  const wide = magic === FAT_MAGIC_64;
  const count = data.readUInt32BE(4);
  if (count === 0 || count > MAX_SLICES) return unread('bad fat header');
  const archSize = wide ? 32 : 20;
  const tableEnd = 8 + count * archSize;
  if (tableEnd > data.length) return unread('the fat header is cut short');

  const slices = Array.from({ length: count }, (_, i) => {
    const at = 8 + i * archSize;
    return {
      cpu: data.readUInt32BE(at),
      offset: wide ? Number(data.readBigUInt64BE(at + 8)) : data.readUInt32BE(at + 8),
      size: wide ? Number(data.readBigUInt64BE(at + 16)) : data.readUInt32BE(at + 12),
    };
  });
  const { offset, size } = slices.find((slice) => slice.cpu === CPU_ARM64) ?? slices[0];
  if (offset < tableEnd || !Number.isSafeInteger(offset)) return unread('bad fat header');
  if (offset >= data.length) return { ...unread('the slice starts beyond the bytes read'), sliceOffset: offset };
  return { ...parseThin(data.subarray(offset, offset + size)), sliceOffset: offset };
}

/** One architecture's Mach-O file: its header, then its load commands. */
function parseThin(data) {
  if (data.length < 4) return unread('the file is cut short');
  const magic = data.readUInt32LE(0);
  if (magic !== MAGIC_32 && magic !== MAGIC_64) return unread('not a Mach-O file');
  const headerSize = magic === MAGIC_64 ? 32 : 28;
  if (data.length < headerSize) return unread('the header is cut short');
  const count = data.readUInt32LE(16);
  const size = data.readUInt32LE(20);
  if (count > MAX_COMMANDS || count * 8 > size) return unread('bad load command count');
  if (headerSize + size > data.length) return unread('the load commands are cut short');
  const commands = data.subarray(headerSize, headerSize + size);

  const loads = new Set();
  let installName = null;
  let encrypted = false;
  let minOS = null;
  let at = 0;
  for (let i = 0; i < count; i += 1) {
    if (at + 8 > commands.length) return unread('bad load command');
    const type = commands.readUInt32LE(at);
    const length = commands.readUInt32LE(at + 4);
    if (length < 8 || at + length > commands.length) return unread('bad load command');
    const command = commands.subarray(at, at + length);
    at += length;

    if (type === ID_DYLIB || LOAD_COMMANDS.has(type)) {
      const name = libraryName(command);
      if (name === null) return unread('bad load command');
      if (type === ID_DYLIB) installName = name || null;
      else if (name && !SYSTEM_LIBRARY.test(name)) loads.add(name);
      if (loads.size > MAX_LOADS) return unread('too many libraries');
    } else if (ENCRYPTION_INFO.has(type)) {
      if (command.length < 20) return unread('bad load command');
      encrypted ||= command.readUInt32LE(16) !== 0; // cryptid
    } else if (type === BUILD_VERSION || type === VERSION_MIN_IPHONEOS) {
      const versionAt = type === BUILD_VERSION ? 12 : 8; // LC_BUILD_VERSION has the platform first
      if (command.length < versionAt + 4) return unread('bad load command');
      minOS ??= versionText(command.readUInt32LE(versionAt));
    }
  }
  return { loads: [...loads], installName, encrypted, minOS };
}

/** The name in a dylib command, which starts at the offset the command gives; null when that is wrong. */
function libraryName(command) {
  if (command.length < 24) return null;
  const start = command.readUInt32LE(8);
  if (start < 24 || start >= command.length) return null;
  const nul = command.indexOf(0, start);
  const end = nul === -1 ? command.length : nul;
  return end - start > MAX_NAME_BYTES ? null : command.toString('utf8', start, end);
}

/** A packed xxxx.yy.zz version as text; null for zero. */
function versionText(packed) {
  if (!packed) return null;
  const patch = packed & 0xff;
  return `${packed >>> 16}.${(packed >>> 8) & 0xff}${patch ? `.${patch}` : ''}`;
}

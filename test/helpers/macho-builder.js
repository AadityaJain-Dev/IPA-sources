// Builds tiny Mach-O files for tests: a header and load commands, no code.

export const CPU = { arm: 12, arm64: 0x0100000c, x86_64: 0x01000007 };

export const LC = {
  loadDylib: 0x0c,
  idDylib: 0x0d,
  loadWeakDylib: 0x80000018,
  reexportDylib: 0x8000001f,
  lazyLoadDylib: 0x20,
  segment64: 0x19,
  encryptionInfo: 0x21,
  encryptionInfo64: 0x2c,
  versionMinIphoneos: 0x25,
  buildVersion: 0x32,
};

/** One load command: `cmd`, its size and `body`, padded to a multiple of 8. */
export function command(cmd, body = Buffer.alloc(0)) {
  const size = Math.ceil((8 + body.length) / 8) * 8;
  const buffer = Buffer.alloc(size);
  buffer.writeUInt32LE(cmd, 0);
  buffer.writeUInt32LE(size, 4);
  body.copy(buffer, 8);
  return buffer;
}

const words = (...values) => {
  const buffer = Buffer.alloc(values.length * 4);
  values.forEach((value, i) => buffer.writeUInt32LE(value, i * 4));
  return buffer;
};

export const dylib = (name, cmd = LC.loadDylib) =>
  command(cmd, Buffer.concat([words(24, 0, 0, 0), Buffer.from(`${name}\0`)]));

export const encryption = (cryptid, cmd = LC.encryptionInfo64) =>
  command(cmd, cmd === LC.encryptionInfo64 ? words(16384, 4096, cryptid, 0) : words(16384, 4096, cryptid));

const version = (text) => {
  const [major, minor = 0, patch = 0] = text.split('.').map(Number);
  return ((major << 16) | (minor << 8) | patch) >>> 0;
};

export const buildVersion = (minOS, platform = 2) => command(LC.buildVersion, words(platform, version(minOS), version('18.0'), 0));

export const versionMin = (minOS) => command(LC.versionMinIphoneos, words(version(minOS), version('18.0')));

/** A thin little-endian Mach-O file. `ncmds` and `sizeofcmds` override the header with wrong values. */
export function buildMachO(commands = [], { bits = 64, ncmds, sizeofcmds, trailing = 64 } = {}) {
  const body = Buffer.concat(commands);
  const header = Buffer.alloc(bits === 64 ? 32 : 28);
  header.writeUInt32LE(bits === 64 ? 0xfeedfacf : 0xfeedface, 0);
  header.writeUInt32LE(bits === 64 ? CPU.arm64 : CPU.arm, 4);
  header.writeUInt32LE(2, 12);
  header.writeUInt32LE(ncmds ?? commands.length, 16);
  header.writeUInt32LE(sizeofcmds ?? body.length, 20);
  return Buffer.concat([header, body, Buffer.alloc(trailing)]);
}

/** A fat (universal) file of `slices` ({ cpu, data }). `wide` uses the 64-bit fat header. */
export function buildFat(slices, { wide = false, align = 4096 } = {}) {
  const archSize = wide ? 32 : 20;
  const header = Buffer.alloc(8 + slices.length * archSize);
  header.writeUInt32BE(wide ? 0xcafebabf : 0xcafebabe, 0);
  header.writeUInt32BE(slices.length, 4);
  const parts = [header];
  let length = header.length;
  slices.forEach(({ cpu, data }, i) => {
    const offset = Math.ceil(length / align) * align;
    const at = 8 + i * archSize;
    header.writeUInt32BE(cpu, at);
    if (wide) {
      header.writeBigUInt64BE(BigInt(offset), at + 8);
      header.writeBigUInt64BE(BigInt(data.length), at + 16);
    } else {
      header.writeUInt32BE(offset, at + 8);
      header.writeUInt32BE(data.length, at + 12);
    }
    parts.push(Buffer.alloc(offset - length), data);
    length = offset + data.length;
  });
  return Buffer.concat(parts);
}

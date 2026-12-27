// Test-only: builds small zip files byte by byte, optionally in ZIP64 form, so the zip reader
// is checked against real layouts without needing binary fixtures in the repo.
import { deflateRawSync, crc32 } from 'node:zlib';

const u16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
const u64 = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };

/** The DOS date and time of a local time, as a zip's file list stores them. */
export const dos = (year, month, day, hour = 0, minute = 0, second = 0) => ({
  dosDate: ((year - 1980) << 9) | (month << 5) | day,
  dosTime: (hour << 11) | (minute << 5) | (second >> 1),
});

/**
 * files: [{ name, data (Buffer|string), method: 0 (stored) | 8 (deflated), localExtra: Buffer (local header only),
 *          dosDate, dosTime (the file list's 16-bit values; default 0) }]
 * options: { zip64: false, comment: '' , prefix: Buffer } prefix bytes simulate a large file before the entries
 */
export function buildZip(files, { zip64 = false, comment = '', prefix = Buffer.alloc(0) } = {}) {
  const parts = [prefix];
  let offset = prefix.length;
  const central = [];
  for (const file of files) {
    const data = Buffer.isBuffer(file.data) ? file.data : Buffer.from(file.data ?? '');
    const method = file.method ?? 8;
    const body = method === 8 ? deflateRawSync(data) : data;
    const name = Buffer.from(file.name, 'utf8');
    const crc = crc32(data);
    const localExtra = file.localExtra ?? Buffer.alloc(0);
    const local = Buffer.concat([
      u32(0x04034b50), u16(20), u16(0x0800), u16(method), u16(0), u16(0), u32(crc),
      u32(body.length), u32(data.length), u16(name.length), u16(localExtra.length), name, localExtra,
    ]);
    parts.push(local, body);
    central.push({ name, method, crc, compressed: body.length, size: data.length, offset, dosDate: file.dosDate ?? 0, dosTime: file.dosTime ?? 0 });
    offset += local.length + body.length;
  }

  const cdStart = offset;
  const cdParts = central.map((entry) => {
    const extra = zip64
      ? Buffer.concat([u16(0x0001), u16(24), u64(entry.size), u64(entry.compressed), u64(entry.offset)])
      : Buffer.alloc(0);
    return Buffer.concat([
      u32(0x02014b50), u16(45), u16(zip64 ? 45 : 20), u16(0x0800), u16(entry.method), u16(entry.dosTime), u16(entry.dosDate), u32(entry.crc),
      u32(zip64 ? 0xffffffff : entry.compressed), u32(zip64 ? 0xffffffff : entry.size),
      u16(entry.name.length), u16(extra.length), u16(0), u16(0), u16(0), u32(0),
      u32(zip64 ? 0xffffffff : entry.offset), entry.name, extra,
    ]);
  });
  const cd = Buffer.concat(cdParts);
  parts.push(cd);
  offset += cd.length;

  if (zip64) {
    const recordOffset = offset;
    const record = Buffer.concat([
      u32(0x06064b50), u64(44), u16(45), u16(45), u32(0), u32(0),
      u64(central.length), u64(central.length), u64(cd.length), u64(cdStart),
    ]);
    const locator = Buffer.concat([u32(0x07064b50), u32(0), u64(recordOffset), u32(1)]);
    parts.push(record, locator);
  }
  const commentBytes = Buffer.from(comment);
  parts.push(Buffer.concat([
    u32(0x06054b50), u16(0), u16(0),
    u16(zip64 ? 0xffff : central.length), u16(zip64 ? 0xffff : central.length),
    u32(zip64 ? 0xffffffff : cd.length), u32(zip64 ? 0xffffffff : cdStart),
    u16(commentBytes.length), commentBytes,
  ]));
  return Buffer.concat(parts);
}

// Test-only: encodes JS values as a binary plist (bplist00) to test the plist reader.
// Supports objects (dict), arrays, strings (ASCII and UTF-16), integers, booleans, numbers (real).

export function encodeBplist(root) {
  const objects = [];
  const add = (value) => {
    const index = objects.length;
    objects.push(null);
    if (Array.isArray(value)) {
      objects[index] = { type: 'array', refs: value.map(add) };
    } else if (value !== null && typeof value === 'object') {
      const keys = Object.keys(value);
      const keyRefs = keys.map(add);
      const valueRefs = keys.map((key) => add(value[key]));
      objects[index] = { type: 'dict', keyRefs, valueRefs };
    } else {
      objects[index] = { type: 'scalar', value };
    }
    return index;
  };
  add(root);
  const refSize = objects.length < 256 ? 1 : 2;

  const intBytes = (n) => {
    if (n >= 0 && n < 0x100) return Buffer.from([0x10, n]);
    if (n >= 0 && n < 0x10000) { const b = Buffer.alloc(3); b[0] = 0x11; b.writeUInt16BE(n, 1); return b; }
    if (n >= 0 && n < 0x100000000) { const b = Buffer.alloc(5); b[0] = 0x12; b.writeUInt32BE(n, 1); return b; }
    const b = Buffer.alloc(9); b[0] = 0x13; b.writeBigInt64BE(BigInt(n), 1); return b;
  };
  const marker = (high, count) =>
    count < 15 ? Buffer.from([(high << 4) | count]) : Buffer.concat([Buffer.from([(high << 4) | 0x0f]), intBytes(count)]);
  const ref = (n) => { const b = Buffer.alloc(refSize); refSize === 1 ? b.writeUInt8(n) : b.writeUInt16BE(n); return b; };

  const encode = (object) => {
    if (object.type === 'array') return Buffer.concat([marker(0xa, object.refs.length), ...object.refs.map(ref)]);
    if (object.type === 'dict') {
      return Buffer.concat([marker(0xd, object.keyRefs.length), ...object.keyRefs.map(ref), ...object.valueRefs.map(ref)]);
    }
    const { value } = object;
    if (value === true) return Buffer.from([0x09]);
    if (value === false) return Buffer.from([0x08]);
    if (Number.isInteger(value)) return intBytes(value);
    if (typeof value === 'number') { const b = Buffer.alloc(9); b[0] = 0x23; b.writeDoubleBE(value, 1); return b; }
    const text = String(value);
    if (/^[\x00-\x7f]*$/.test(text)) return Buffer.concat([marker(0x5, text.length), Buffer.from(text, 'ascii')]);
    const utf16 = Buffer.from(text, 'utf16le').swap16();
    return Buffer.concat([marker(0x6, utf16.length / 2), utf16]);
  };

  const chunks = [Buffer.from('bplist00')];
  const offsets = [];
  let position = 8;
  for (const object of objects) {
    const bytes = encode(object);
    offsets.push(position);
    chunks.push(bytes);
    position += bytes.length;
  }
  const offsetSize = position < 256 ? 1 : position < 65536 ? 2 : 4;
  const table = Buffer.alloc(offsets.length * offsetSize);
  offsets.forEach((offset, i) => table.writeUIntBE(offset, i * offsetSize, offsetSize));
  const trailer = Buffer.alloc(32);
  trailer[6] = offsetSize;
  trailer[7] = refSize;
  trailer.writeBigUInt64BE(BigInt(objects.length), 8);
  trailer.writeBigUInt64BE(0n, 16);
  trailer.writeBigUInt64BE(BigInt(position), 24);
  return Buffer.concat([...chunks, table, trailer]);
}

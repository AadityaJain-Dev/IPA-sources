import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findCentralDirectory, parseCentralDirectory, readLocalFile, localFileRange, inflateEntry, ZipError, ZipNeedMoreError } from '../src/zip.js';
import { crc32, deflateRawSync } from 'node:zlib';
import { buildZip, dos } from './helpers/zip-builder.js';

const files = [
  { name: 'Payload/', data: '', method: 0 },
  { name: 'Payload/YouTube.app/Info.plist', data: '<plist>hello</plist>'.repeat(20), method: 8 },
  { name: 'Payload/YouTube.app/Frameworks/YTKACE.dylib', data: 'binary', method: 0 },
  { name: 'Payload/YouTube.app/PlugIns/Widget.appex/Info.plist', data: 'x', method: 8 },
  { name: 'Payload/YouTube.app/Ünïcode name.txt', data: 'é', method: 8 },
];

/** Simulates reading the last `tailSize` bytes of a remote file. */
function tailOf(zip, tailSize) {
  return zip.subarray(Math.max(0, zip.length - tailSize));
}

for (const zip64 of [false, true]) {
  const label = zip64 ? 'ZIP64' : 'normal';

  test(`${label}: finds and parses the central directory from the tail`, () => {
    const zip = buildZip(files, { zip64, comment: 'a comment', prefix: Buffer.alloc(5000) });
    const directory = findCentralDirectory(tailOf(zip, 131072), zip.length);
    assert.equal(directory.count, files.length);
    const cd = zip.subarray(directory.offset, directory.offset + directory.size);
    const entries = parseCentralDirectory(cd);
    assert.deepEqual(entries.map((entry) => entry.name), files.map((file) => file.name));
    const plist = entries[1];
    assert.equal(plist.method, 8);
    assert.equal(plist.uncompressedSize, files[1].data.length);
    assert.ok(plist.localHeaderOffset >= 5000);
  });

  test(`${label}: each file list record gives the file's CRC32 and DOS date and time`, () => {
    const stamp = dos(2026, 3, 14, 15, 9, 26);
    const zip = buildZip(files.map((file) => ({ ...file, ...stamp })), { zip64 });
    const directory = findCentralDirectory(tailOf(zip, 131072), zip.length);
    const entries = parseCentralDirectory(zip.subarray(directory.offset, directory.offset + directory.size));
    assert.deepEqual(entries.map((entry) => entry.crc32), files.map((file) => crc32(Buffer.from(file.data))));
    assert.deepEqual(entries.map(({ dosDate, dosTime }) => ({ dosDate, dosTime })), files.map(() => stamp));
  });

  test(`${label}: reads stored and deflated files through their local headers`, () => {
    const zip = buildZip(files, { zip64 });
    const directory = findCentralDirectory(tailOf(zip, 131072), zip.length);
    const entries = parseCentralDirectory(zip.subarray(directory.offset, directory.offset + directory.size));
    for (const [index, entry] of entries.entries()) {
      const { start, end } = localFileRange(entry);
      const data = readLocalFile(zip.subarray(start, end + 1), entry);
      assert.equal(data.toString('utf8'), files[index].data);
    }
  });
}

test('a tail that starts inside the central directory still gives its absolute position', () => {
  const zip = buildZip(files, { prefix: Buffer.alloc(200000) });
  const tail = tailOf(zip, 131072);
  const directory = findCentralDirectory(tail, zip.length);
  assert.ok(directory.offset > 200000);
  assert.equal(directory.offset + directory.size + 22, zip.length);
});

test('readLocalFile asks for more bytes when the local header has a large extra field', () => {
  const zip = buildZip([{ name: 'a.txt', data: 'hello', method: 0 }]);
  const directory = findCentralDirectory(zip, zip.length);
  const [entry] = parseCentralDirectory(zip.subarray(directory.offset, directory.offset + directory.size));
  assert.throws(
    () => readLocalFile(zip.subarray(0, 32), entry),
    (error) => error instanceof ZipNeedMoreError && error.needed === 30 + 5 + 5,
  );
});

test('rejects data without an end-of-central-directory record', () => {
  assert.throws(() => findCentralDirectory(Buffer.from('this is not a zip file at all'), 29), ZipError);
});

test('rejects a central directory with a bad signature', () => {
  assert.throws(() => parseCentralDirectory(Buffer.alloc(60)), /central directory/);
});


// Text that compresses, but not to almost nothing, so that a cut stream still holds something.
const big = Buffer.from(Array.from({ length: 4000 }, (_, i) => `line ${i} ${(i * 7919) % 10007}`).join('\n'));
const packed = deflateRawSync(big);
const deflated = { name: 'big.txt', method: 8, compressedSize: packed.length };
const stored = { name: 'big.bin', method: 0, compressedSize: big.length };
const zipError = (pattern) => (error) => error instanceof ZipError && pattern.test(error.message);

test('inflateEntry returns a stored entry as it is, and inflates a deflated one', () => {
  const after = Buffer.from('the next local header');
  assert.deepEqual(inflateEntry(stored, Buffer.concat([big, after]), { maxBytes: big.length }), big);
  assert.deepEqual(inflateEntry(deflated, Buffer.concat([packed, after]), { maxBytes: big.length }), big);
  assert.deepEqual(inflateEntry(deflated, packed, { maxBytes: big.length, partial: true }), big);
});

test('inflateEntry: a truncated deflate stream gives the bytes it has with partial, and fails without', () => {
  const cut = packed.subarray(0, 1000);
  const start = inflateEntry(deflated, cut, { maxBytes: big.length, partial: true });
  assert.ok(start.length > 1000 && start.length < big.length);
  assert.deepEqual(start, big.subarray(0, start.length));
  assert.throws(() => inflateEntry(deflated, cut, { maxBytes: big.length }), zipError(/big\.txt is cut short/));
  assert.throws(() => inflateEntry(stored, big.subarray(0, 1000), { maxBytes: big.length }), zipError(/big\.bin is cut short/));
  assert.deepEqual(inflateEntry(stored, big.subarray(0, 1000), { maxBytes: big.length, partial: true }), big.subarray(0, 1000));
  assert.equal(inflateEntry(deflated, Buffer.alloc(0), { maxBytes: 100, partial: true }).length, 0);
});

test('inflateEntry: output over maxBytes fails, or is cut at exactly maxBytes with partial', () => {
  for (const [entry, bytes] of [[stored, big], [deflated, packed]]) {
    assert.throws(() => inflateEntry(entry, bytes, { maxBytes: 5000 }), zipError(/more than 5000 bytes/));
    for (const maxBytes of [1, 5000, big.length - 1]) {
      assert.deepEqual(inflateEntry(entry, bytes, { maxBytes, partial: true }), big.subarray(0, maxBytes));
    }
  }
  // Very compressible data: one byte of input makes hundreds of bytes of output.
  const zeros = deflateRawSync(Buffer.alloc(10_000_000));
  const entry = { name: 'zeros', method: 8, compressedSize: zeros.length };
  assert.deepEqual(inflateEntry(entry, zeros, { maxBytes: 100_000, partial: true }), Buffer.alloc(100_000));
});

test('inflateEntry: without maxBytes there is still a cap', () => {
  const zeros = deflateRawSync(Buffer.alloc(9 * 1024 * 1024));
  assert.throws(() => inflateEntry({ name: 'z', method: 8, compressedSize: zeros.length }, zeros), zipError(/more than 8388608 bytes/));
});

test('inflateEntry: damaged data and other compressions fail with a clear error that quotes no content', () => {
  const secret = Buffer.from('secret@example.com '.repeat(50));
  for (const partial of [false, true]) {
    assert.throws(() => inflateEntry({ name: 'a', method: 8, compressedSize: secret.length }, secret, { maxBytes: 100, partial }),
      (error) => zipError(/Could not inflate a/)(error) && !error.message.includes('secret'));
    assert.throws(() => inflateEntry({ name: 'a', method: 14, compressedSize: 4 }, secret, { maxBytes: 100, partial }), zipError(/Unsupported compression method 14/));
  }
  // A name is untrusted too: it cannot add lines to a report, or fill it.
  const hostile = `a\n# heading${'x'.repeat(1000)}`;
  assert.throws(() => inflateEntry({ name: hostile, method: 14, compressedSize: 0 }, secret, { maxBytes: 100 }),
    (error) => !error.message.includes('\n') && error.message.length < 300);
});

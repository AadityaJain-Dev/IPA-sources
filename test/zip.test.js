import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findCentralDirectory, parseCentralDirectory, readLocalFile, localFileRange, ZipError, ZipNeedMoreError } from '../src/zip.js';
import { buildZip } from './helpers/zip-builder.js';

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

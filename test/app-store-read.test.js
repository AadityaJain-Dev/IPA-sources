// The reader's iTunesMetadata.plist read: the record's `appStore` (docs/design.md, "IPA inspection").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createIpaReader, HostTroubleError } from '../src/ipa-reader.js';
import { MAX_PLIST_BYTES } from '../src/itunes-metadata.js';
import { findLocalHeader } from '../src/zip.js';
import { fakeFetch } from './helpers/fake-host.js';
import { buildZip } from './helpers/zip-builder.js';
import { encodeBplist } from './helpers/bplist-builder.js';
import { randomBytes } from 'node:crypto';

const URL_A = 'https://github.com/o/r/releases/download/v1/App.ipa';
const NAME = 'iTunesMetadata.plist';
const PLIST = 'Payload/App.app/Info.plist';

const appStore = {
  itemId: 878783582,
  softwareVersionBundleId: 'com.example.game',
  itemName: 'Example Game',
  artistName: 'Example Studio',
  artistId: 123456789,
  genre: 'Games',
  genreId: 6014,
  subgenres: [{ genreId: 7014, genre: 'Role Playing' }],
  releaseDate: '2014-05-01T07:00:00Z',
};

// Invented purchase data, under the keys Apple uses: none of it may reach the record.
const personal = {
  appleId: 'someone@example.com',
  userName: 'Zebedee Quill',
  purchaseDate: '2024-01-02T03:04:05Z',
  'com.apple.iTunesStore.downloadInfo': {
    accountInfo: { AppleID: 'someone@example.com', DSPersonID: 1122334455, FirstName: 'Zebedee', LastName: 'Quill' },
    purchaseDate: '2024-01-02T03:04:05Z',
  },
};
const PERSONAL = ['someone@example.com', 'Zebedee', 'Quill', '2024-01-02', '1122334455', 'appleId', 'userName', 'accountInfo'];

const infoPlist = encodeBplist({ CFBundleIdentifier: 'com.example.app', CFBundleShortVersionString: '1.0', CFBundleVersion: '1' });

/** An IPA with `file` (a zip-builder file, without its name) as iTunesMetadata.plist; no file when it is null. */
const ipaWith = (file) => buildZip(
  [
    ...(file ? [{ name: NAME, ...file }] : []),
    { name: PLIST, data: infoPlist },
    { name: 'Payload/App.app/Frameworks/Tweak.dylib', data: 'lib' },
  ],
  // Keeps every entry outside the tail already downloaded.
  { prefix: Buffer.alloc(200_000) },
);

/** Reads `zip`; `entryRequests` is how many range requests came after the size and the zip's tail. */
async function read(zip) {
  const fetch = fakeFetch({ [URL_A]: zip });
  const facts = await createIpaReader({ fetch })(URL_A);
  return { facts, entryRequests: fetch.requests.filter((request) => request.range).length - 1 };
}

function assertNothingPersonal(facts) {
  const json = JSON.stringify(facts);
  for (const value of PERSONAL) assert.ok(!json.includes(value), `${value} must not be kept`);
}

test('iTunesMetadata.plist is read once, and only its allowlisted keys are kept', async () => {
  const { facts, entryRequests } = await read(ipaWith({ data: encodeBplist({ ...personal, ...appStore }) }));
  assert.deepEqual(facts.appStore, appStore);
  assertNothingPersonal(facts);
  assert.equal(entryRequests, 2, 'iTunesMetadata.plist and Info.plist');
  assert.equal(facts.bundleID, 'com.example.app');
  assert.deepEqual(facts.libraries, ['Tweak.dylib']);
});

test('without the file, appStore is null and nothing extra is asked for', async () => {
  const { facts, entryRequests } = await read(ipaWith(null));
  assert.equal(facts.appStore, null);
  assert.equal(facts.hasITunesMetadata, false);
  assert.equal(entryRequests, 1, 'Info.plist only');
});

test('a broken file gives null, and the rest of the build is still read', async () => {
  const lzma = ipaWith({ data: encodeBplist(appStore) });
  const central = lzma.indexOf(Buffer.from('504b0102', 'hex'));
  lzma.writeUInt16LE(14, central + 10);
  const broken = [
    ipaWith({ data: 'someone@example.com is not a plist' }),
    ipaWith({ data: Buffer.from('<plist><dict><key>appleId</key><integer>someone@example.com</integer></dict></plist>') }),
    ipaWith({ data: '' }),
    lzma,
  ];
  for (const zip of broken) {
    const { facts } = await read(zip);
    assert.equal(facts.appStore, null);
    assert.equal(facts.hasITunesMetadata, true);
    assert.equal(facts.bundleID, 'com.example.app');
    assertNothingPersonal(facts);
  }
});

test('a file over the cap gives null, and is not downloaded when the file list already says so', async () => {
  const padded = encodeBplist({ ...appStore, pad: 'x'.repeat(MAX_PLIST_BYTES) });
  const inflated = await read(ipaWith({ data: padded }));
  assert.equal(inflated.facts.appStore, null);
  assert.equal(inflated.facts.bundleID, 'com.example.app');

  const packed = await read(ipaWith({ data: randomBytes(MAX_PLIST_BYTES + 1), method: 0 }));
  assert.equal(packed.facts.appStore, null);
  assert.equal(packed.facts.bundleID, 'com.example.app');
  assert.equal(packed.entryRequests, 1, 'Info.plist only');
});

test('a record without a readable Info.plist still carries appStore', async () => {
  const zip = ipaWith({ data: encodeBplist({ ...personal, ...appStore }) });
  zip.writeUInt16LE(14, findLocalHeader(zip, PLIST) + 8);
  const signature = Buffer.from('504b0102', 'hex');
  zip.writeUInt16LE(14, zip.indexOf(signature, zip.indexOf(signature) + 1) + 10);
  const { facts } = await read(zip);
  assert.ok(facts.unchecked);
  assert.deepEqual(facts.appStore, appStore);
  assertNothingPersonal(facts);
});

test('a struggling host is host trouble, not a missing appStore', async () => {
  const zip = ipaWith({ data: encodeBplist(appStore) });
  const at = findLocalHeader(zip, NAME);
  const fetch = fakeFetch({ [URL_A]: (r) => (r.range?.startsWith(`bytes=${at}-`) ? new Response('', { status: 429 }) : r.serve(zip)) });
  await assert.rejects(createIpaReader({ fetch })(URL_A), (error) => error instanceof HostTroubleError && error.status === 429);
});

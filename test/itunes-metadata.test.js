import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appStoreFacts, parseAppStore, MAX_PLIST_BYTES } from '../src/itunes-metadata.js';
import { parsePlist } from '../src/plist.js';
import { encodeBplist } from './helpers/bplist-builder.js';

const KEYS = [
  'itemId',
  'softwareVersionBundleId',
  'itemName',
  'artistName',
  'artistId',
  'genre',
  'genreId',
  'subgenres',
  'releaseDate',
];
const allNull = Object.fromEntries(KEYS.map((key) => [key, null]));

const metadata = {
  itemId: 878783582,
  softwareVersionBundleId: 'com.example.game',
  itemName: 'Example Game',
  artistName: 'Example Studio',
  artistId: 123456789,
  genre: 'Games',
  genreId: 6014,
  subgenres: [
    { genreId: 7014, genre: 'Role Playing' },
    { genreId: 7001, genre: 'Action' },
  ],
  releaseDate: '2014-05-01T07:00:00Z',
};

// Invented purchase data: none of these strings may appear in any output.
const personal = {
  appleId: 'someone@example.com',
  userName: 'Some One',
  purchaseDate: '2024-01-02T03:04:05Z',
  'com.apple.iTunesStore.downloadInfo': {
    accountInfo: { AppleID: 'someone@example.com', DSPersonID: 1122334455, FirstName: 'Some', LastName: 'One' },
    purchaseDate: '2024-01-02T03:04:05Z',
  },
};
const PERSONAL_VALUES = ['someone@example.com', 'Some', '2024-01-02', '1122334455'];

const xmlPlist = (body) => Buffer.from(`<?xml version="1.0" encoding="UTF-8"?><plist version="1.0">${body}</plist>`);

test('keeps every allowlisted key as the plist gives it', () => {
  assert.deepEqual(appStoreFacts(metadata), metadata);
});

test('drops the Apple ID, name, purchase and download details', () => {
  const facts = appStoreFacts({ ...personal, ...metadata });
  assert.deepEqual(Object.keys(facts), KEYS);
  const json = JSON.stringify(facts);
  for (const value of PERSONAL_VALUES) assert.ok(!json.includes(value), `${value} must be dropped`);
});

test('drops extra keys inside a subgenre', () => {
  const facts = appStoreFacts({ subgenres: [{ genreId: 7001, genre: 'Action', appleId: 'someone@example.com' }] });
  assert.deepEqual(facts.subgenres, [{ genreId: 7001, genre: 'Action' }]);
});

test('gives every key, null, for an empty dictionary', () => {
  assert.deepEqual(appStoreFacts({}), allNull);
});

test('keeps the keys it has and gives null for the missing ones', () => {
  assert.deepEqual(appStoreFacts({ itemName: 'Example Game', genreId: 6014 }), {
    ...allNull,
    itemName: 'Example Game',
    genreId: 6014,
  });
});

for (const key of ['itemId', 'artistId', 'genreId']) {
  test(`${key} is a whole number, also when written as a string of digits`, () => {
    assert.equal(appStoreFacts({ [key]: 6014 })[key], 6014);
    assert.equal(appStoreFacts({ [key]: '6014' })[key], 6014);
  });

  test(`${key} of any other type or form is null`, () => {
    const wrong = ['', ' 6014', '6014a', '-1', '1.5', '1e3', '99999999999999999999', -1, 1.5, NaN, Infinity, 2n ** 64n, true, null, [6014], { id: 6014 }, Buffer.from('6014')];
    for (const value of wrong) assert.equal(appStoreFacts({ [key]: value })[key], null, String(value));
  });
}

for (const key of ['softwareVersionBundleId', 'itemName', 'artistName', 'genre', 'releaseDate']) {
  test(`${key} is a string, kept exactly; any other type is null`, () => {
    assert.equal(appStoreFacts({ [key]: ' Photo & Video ' })[key], ' Photo & Video ');
    for (const value of ['', '   ', 42, true, null, ['a'], { a: 'b' }, Buffer.from('a')]) {
      assert.equal(appStoreFacts({ [key]: value })[key], null, String(value));
    }
  });

  test(`${key} over the length cap is null, not cut short`, () => {
    assert.equal(appStoreFacts({ [key]: 'x'.repeat(256) })[key], 'x'.repeat(256));
    assert.equal(appStoreFacts({ [key]: 'x'.repeat(257) })[key], null);
  });
}

test('subgenres keep the plist order, and a numeric string genreId becomes a number', () => {
  const facts = appStoreFacts({ subgenres: [{ genreId: '7014', genre: 'Role Playing' }, { genreId: 7001, genre: 'Action' }] });
  assert.deepEqual(facts.subgenres, [
    { genreId: 7014, genre: 'Role Playing' },
    { genreId: 7001, genre: 'Action' },
  ]);
});

test('drops a bad subgenre item and keeps the good ones', () => {
  const good = { genreId: 7001, genre: 'Action' };
  const bad = [null, 'Action', 7001, [], {}, { genreId: 7002 }, { genre: 'Arcade' }, { genreId: 'seven', genre: 'x' }, { genreId: 7003, genre: 5 }, { genreId: 7004, genre: '' }];
  assert.deepEqual(appStoreFacts({ subgenres: [...bad, good, ...bad] }).subgenres, [good]);
});

test('subgenres of a wrong type is null, and an empty list stays empty', () => {
  for (const value of ['Action', 7001, { genreId: 7001, genre: 'Action' }, true]) {
    assert.equal(appStoreFacts({ subgenres: value }).subgenres, null);
  }
  assert.deepEqual(appStoreFacts({ subgenres: [] }).subgenres, []);
});

test('caps the number of subgenres', () => {
  const many = Array.from({ length: 1000 }, (_, i) => ({ genreId: 7000 + i, genre: `Genre ${i}` }));
  assert.deepEqual(appStoreFacts({ subgenres: many }).subgenres, many.slice(0, 16));
});

test('gives null when the plist is not a dictionary', () => {
  for (const value of [undefined, null, 'x', 1, true, [], [metadata], Buffer.from('x')]) {
    assert.equal(appStoreFacts(value), null);
  }
});

test('does not read keys from an inherited prototype', () => {
  const plist = parsePlist(xmlPlist('<dict><key>__proto__</key><dict><key>itemId</key><integer>1</integer></dict></dict>'));
  assert.deepEqual(appStoreFacts(plist), allNull);
});

test('parseAppStore reads an XML and a binary iTunesMetadata.plist', () => {
  assert.deepEqual(parseAppStore(encodeBplist({ ...personal, ...metadata })), metadata);
  const xml = xmlPlist(`<dict>
    <key>appleId</key><string>someone@example.com</string>
    <key>itemId</key><integer>878783582</integer>
    <key>releaseDate</key><date>2014-05-01T07:00:00Z</date>
    <key>subgenres</key><array><dict><key>genre</key><string>Action</string><key>genreId</key><integer>7001</integer></dict></array>
  </dict>`);
  assert.deepEqual(parseAppStore(xml), {
    ...allNull,
    itemId: 878783582,
    releaseDate: '2014-05-01T07:00:00Z',
    subgenres: [{ genreId: 7001, genre: 'Action' }],
  });
});

test('parseAppStore gives null for a broken plist, and no error quotes it', () => {
  // Both break on a value or a key that holds the Apple ID.
  const personalBroken = [
    xmlPlist('<dict><key>appleId</key><integer>someone@example.com</integer></dict>'),
    xmlPlist('<dict><key>someone@example.com</key></dict>'),
  ];
  for (const buffer of personalBroken) {
    assert.throws(() => parsePlist(buffer), (error) => !error.message.includes('someone@example.com'));
    assert.equal(parseAppStore(buffer), null);
  }
  const deep = xmlPlist('<array>'.repeat(5000) + '</array>'.repeat(5000));
  for (const buffer of [Buffer.alloc(0), Buffer.from('hello'), encodeBplist(metadata).subarray(0, 40), deep]) {
    assert.equal(parseAppStore(buffer), null);
  }
});

test('parseAppStore gives null for a plist over the size cap', () => {
  const withPadding = (length) => xmlPlist(`<dict><key>itemId</key><integer>1</integer><key>pad</key><string>${'x'.repeat(length)}</string></dict>`);
  const overhead = withPadding(0).length;
  assert.equal(parseAppStore(withPadding(MAX_PLIST_BYTES - overhead)).itemId, 1);
  assert.equal(parseAppStore(withPadding(MAX_PLIST_BYTES - overhead + 1)), null);
});

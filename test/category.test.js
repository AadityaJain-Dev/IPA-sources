import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CATEGORIES, categoryOfGenre, categoryOfText, genresByBundleID } from '../src/category.js';

// One row per line of the spec's table (.scratch/source-categories/spec.md, "App Store genres to Store categories").
const TABLE = {
  games: [[6014, 'Games']],
  'photo-video': [[6008, 'Photo & Video'], [6027, 'Graphics & Design']],
  social: [[6005, 'Social Networking']],
  developer: [[6026, 'Developer Tools']],
  entertainment: [[6016, 'Entertainment'], [6011, 'Music'], [6018, 'Books'], [6009, 'News'], [6021, 'Magazines & Newspapers']],
  lifestyle: [[6012, 'Lifestyle'], [6013, 'Health & Fitness'], [6020, 'Medical'], [6023, 'Food & Drink'], [6024, 'Shopping'], [6003, 'Travel'], [6004, 'Sports']],
  utilities: [[6002, 'Utilities'], [6007, 'Productivity'], [6000, 'Business'], [6015, 'Finance'], [6001, 'Weather'], [6006, 'Reference'], [6010, 'Navigation'], [6017, 'Education'], [6022, 'Catalogs']],
  other: [[6025, 'Stickers']],
};

for (const [category, genres] of Object.entries(TABLE)) {
  test(`genres of ${category}, by ID and by name alone`, () => {
    for (const [genreId, genre] of genres) {
      assert.equal(categoryOfGenre({ genreId }), category, `${genreId}`);
      assert.equal(categoryOfGenre({ genreId: null, genre }), category, genre);
    }
  });
}

test('every game subgenre is games, and any other ID is other', () => {
  for (let genreId = 7001; genreId <= 7019; genreId += 1) assert.equal(categoryOfGenre({ genreId }), 'games');
  assert.equal(categoryOfGenre({ genreId: 7020 }), 'other');
  assert.equal(categoryOfGenre({ genreId: 1, genre: 'Games' }), 'other', 'the ID wins over the name');
});

test('no genre: no ID and no name the table knows', () => {
  for (const nothing of [undefined, null, {}, { genreId: null }, { genreId: null, genre: null }, { genre: 'Jeux' }, { genre: 'constructor' }, { genreId: '6014' }]) {
    assert.equal(categoryOfGenre(nothing), null, JSON.stringify(nothing));
  }
});

test('an Entry\'s own category: the eight values and their aliases, whatever the case', () => {
  for (const value of CATEGORIES) assert.equal(categoryOfText(` ${value.toUpperCase()} `), value);
  const aliases = { Game: 'games', 'Photo & Video': 'photo-video', 'photo and video': 'photo-video', photo: 'photo-video', Video: 'photo-video', utility: 'utilities', Tools: 'utilities', 'Social Networking': 'social', 'Developer Tools': 'developer' };
  for (const [value, category] of Object.entries(aliases)) assert.equal(categoryOfText(value), category, value);
  for (const value of ['Tweaked', 'Emulators', 'stores', 'constructor', '', undefined, 5, {}]) assert.equal(categoryOfText(value), null);
});

const ok = (bundleID, appStore) => ({ status: 'ok', bundleID, appStore });
const entry = (url, date) => ({ name: 'A', downloadURL: url, versionDate: date });

test('the genre map: the newest build\'s plist genre across all Entries, else the App Store record', () => {
  const facts = new Map([
    ['https://d/old', ok('a.plist', { genreId: 6014, genre: 'Games' })],
    ['https://d/new', ok('a.plist', { genreId: 6005, genre: 'Social Networking' })],
    ['https://d/newest', ok('a.plist', { genreId: null, genre: null })],
    ['https://d/v1', ok('a.store', undefined)],
    ['https://d/null', ok('a.store', null)],
    ['https://d/gone', ok('a.gone', null)],
    ['https://d/delisted', ok('a.delisted', null)],
  ]);
  const entries = [['old', '2026-01-01'], ['new', '2026-02-01'], ['newest', '2026-03-01'], ['v1', '2026-01-01'], ['null', '2026-01-02'], ['gone', '2026-01-01'], ['delisted', '2026-01-01']]
    .map(([name, date]) => entry(`https://d/${name}`, date));
  const records = new Map([
    ['a.plist', { key: 'a.plist', status: 'ok', primaryGenreId: 6016 }],
    ['a.store', { key: 'a.store', status: 'ok', primaryGenreId: 6008, primaryGenreName: 'Photo & Video', genreIds: ['6008', '7001'] }],
    ['a.gone', { key: 'a.gone', status: 'missing', primaryGenreId: 6014 }],
    ['a.delisted', { key: 'a.delisted', status: 'ok', missingSince: '2026-01-01', primaryGenreId: 6007 }],
  ]);
  const genres = genresByBundleID(entries, facts, records);
  assert.deepEqual(Object.fromEntries([...genres].map(([id, genre]) => [id, categoryOfGenre(genre)])), { 'a.plist': 'social', 'a.store': 'photo-video', 'a.delisted': 'utilities' });
});

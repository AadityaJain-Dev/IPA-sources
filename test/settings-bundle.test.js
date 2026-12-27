import { test } from 'node:test';
import assert from 'node:assert/strict';
import { settingsLabels, featureLabelsFromStrings, MAX_LABELS } from '../src/settings-bundle.js';
import { parseStringsFile } from '../src/strings-file.js';

const strings = (text) => parseStringsFile(Buffer.from(text));

// Modelled on a PreferenceLoader Root.plist, as parsePlist returns it.
const rootPlist = {
  title: 'YTLite',
  items: [
    { cell: 'PSGroupCell', label: 'PLAYER', footerText: 'Restart the app to apply changes.' },
    { cell: 'PSSwitchCell', label: 'BACKGROUND_PLAYBACK', key: 'backgroundPlayback' },
    { cell: 'PSSwitchCell', label: 'Hide Shorts', key: 'hideShorts' },
    { cell: 'PSGroupCell' },
    { cell: 'PSLinkCell', label: 'DOWNLOADS' },
    { cell: 'PSSwitchCell', label: 'NOT_TRANSLATED' },
    { cell: 'PSButtonCell', label: 'Clear cache' },
    { cell: 'PSSwitchCell', label: '' },
    { cell: 'PSSwitchCell', label: '   ' },
    { cell: 'PSSwitchCell', label: 'hide shorts' },
    { cell: 'PSSwitchCell', label: 'BG_AGAIN' },
    { cell: 'PSSliderCell' },
  ],
};

const english = strings(`
"PLAYER" = "Player";
"BACKGROUND_PLAYBACK" = "Background playback";
"DOWNLOADS" = "Download videos:";
"BG_AGAIN" = "Background playback";
"Clear cache" = "Clear the cache";
`);

test('gives the labels of a Root.plist, translated, without group titles, blanks or repeats', () => {
  assert.deepEqual(settingsLabels(rootPlist, english), [
    'Background playback',
    'Hide Shorts',
    'Download videos',
    'Clear the cache',
  ]);
});

test('keeps a plain label without a translation and drops a bare key without one', () => {
  assert.deepEqual(settingsLabels(rootPlist), ['Hide Shorts', 'DOWNLOADS', 'Clear cache']);
});

test('gives nothing for a Root.plist without usable items, without throwing', () => {
  const bad = [undefined, null, 'x', [], {}, { items: 'x' }, { items: [null, 1, 'x', [], {}, { label: 7 }] }];
  for (const plist of bad) assert.deepEqual(settingsLabels(plist, english), [], JSON.stringify(plist));
  assert.deepEqual(settingsLabels({ items: [{ label: 'Hide ads' }] }, 'not a map'), ['Hide ads']);
});

test('cleans labels and caps their length and number', () => {
  const labels = (...values) => settingsLabels({ items: values.map((label) => ({ label })) });
  assert.deepEqual(labels('  Hide\n\tads\u0007 ', 'Block \u202eads', 'bad \ud800 text'), ['Hide ads', 'Block ads', 'bad \ufffd text']);
  assert.deepEqual(labels('x'.repeat(81), 'y'.repeat(100_000), 'Short'), ['Short']);
  const many = Array.from({ length: MAX_LABELS + 5 }, (_, i) => `Option ${i}`);
  assert.equal(labels(...many).length, MAX_LABELS);
});

// Modelled on the English strings of a bundle with no Root.plist, such as YTLite.bundle or YouPiP.bundle.
const tweakStrings = strings(`
/* Interface words */
"OK" = "OK";
"Cancel" = "Cancel";
"Done" = "Done";
"Settings" = "Settings";
"Error" = "Error";
"Yes" = "Yes";
"Version" = "Version:";

/* Features */
"BACKGROUND_PLAYBACK" = "Background playback";
"HIDE_SHORTS" = "Hide Shorts";
"DOWNLOAD_VIDEOS" = "Download videos";
"SPEED" = "100% volume boost";

/* Alerts and descriptions */
"RESTART_DESC" = "Restart the app to apply changes.";
"RESET_ASK" = "Reset all settings?";
"THANKS" = "Thank you!";
"LOADING" = "Loading...";
"WAIT" = "Please wait…";
"LONG" = "Hides the Shorts tab from the bottom bar";

/* Messages with placeholders */
"SAVED" = "Saved %@";
"COUNT" = "%d videos queued";
"SIZE" = "Size: %.2f MB";
"ORDER" = "%1$@ of %2$lu";

/* Not names */
"URL" = "https://github.com/example/tweak";
"DASH" = "—";
"EMPTY" = "";
"MULTI" = "First line\\nSecond line";
"KEY_AS_VALUE" = "SOME_OTHER_KEY";

/* Repeats */
"HIDE_SHORTS_TITLE" = "Hide shorts";
"PIP" = "Picture in Picture";
`);

test('keeps feature names and drops sentences, placeholders and interface words', () => {
  assert.deepEqual(featureLabelsFromStrings(tweakStrings), [
    'Background playback',
    'Hide Shorts',
    'Download videos',
    '100% volume boost',
    'Picture in Picture',
  ]);
});

test('keeps at most six words', () => {
  const two = strings('"a" = "one two three four five six"; "b" = "one two three four five six seven";');
  assert.deepEqual(featureLabelsFromStrings(two), ['one two three four five six']);
});

test('caps the number of feature names', () => {
  const many = new Map(Array.from({ length: MAX_LABELS + 5 }, (_, i) => [`k${i}`, `Option ${i}`]));
  assert.equal(featureLabelsFromStrings(many).length, MAX_LABELS);
});

test('gives no feature names for bad input, without throwing', () => {
  for (const input of [undefined, null, {}, [], 'x', new Map(), new Map([['a', 1], ['b', null]])]) {
    assert.deepEqual(featureLabelsFromStrings(input), []);
  }
});

// The extension types pass (src/extension-pass.js), run by the real runner over small IPAs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { validateConfig } from '../src/config.js';
import { runPasses } from '../src/passes.js';
import { readPassStore } from '../src/pass-store.js';
import { createIpaReader } from '../src/ipa-reader.js';
import { PASSES } from '../src/pipeline.js';
import { createExtensionTypesPass, extensionTypeKey, extensionTypesPass } from '../src/extension-pass.js';
import { fakeFetch, fakeClock } from './helpers/fake-host.js';
import { buildZip } from './helpers/zip-builder.js';
import { encodeBplist } from './helpers/bplist-builder.js';

const DAY = 24 * 3600 * 1000;
const APP = 'com.example.app';
const config = validateConfig({
  aggregateURL: 'https://fastsign.dev/repo.json',
  baseURL: 'https://example.github.io/x',
  identifierPrefix: 'io.github.example.x',
  ipaReads: { concurrency: { default: 2 }, delayMs: 10, timeoutMs: 1000, maxTries: 3 },
});
const url = (n) => `https://files.example.com/App${n}.ipa`;

const widget = { NSExtension: { NSExtensionPointIdentifier: 'com.apple.widgetkit-extension' } };
const share = { NSExtension: { NSExtensionPointIdentifier: 'com.apple.share-services' } };
const appIntents = { EXAppExtensionAttributes: { EXExtensionPointIdentifier: 'com.apple.appintents-extension' } };

const xml = (point) =>
  `<?xml version="1.0"?><plist version="1.0"><dict><key>NSExtension</key><dict><key>NSExtensionPointIdentifier</key><string>${point}</string></dict></dict></plist>`;

/**
 * An IPA with extensions, each `[folder, name, plist]`: an object is written as a binary plist, a string or Buffer as
 * it is, and `null` leaves the Info.plist out.
 */
function makeIpa(extensions) {
  return buildZip([
    { name: 'Payload/App.app/Info.plist', data: encodeBplist({ CFBundleIdentifier: APP }) },
    ...extensions.map(([folder, name, plist]) => {
      const file = `Payload/App.app/${folder}/${name}.appex/${plist === null ? 'Code' : 'Info.plist'}`;
      const data = plist === null || typeof plist === 'string' || Buffer.isBuffer(plist) ? plist ?? 'code' : encodeBplist(plist);
      return { name: file, data };
    }),
  ]);
}

/** `ipas`: { url: extensions }, newest first. The builds are what the IPA reads would have stored. */
function setup(ipas, { bundleID = APP, clock = fakeClock() } = {}) {
  const files = Object.fromEntries(Object.entries(ipas).map(([u, extensions]) => [u, makeIpa(extensions)]));
  const fetch = fakeFetch(files);
  const builds = Object.entries(ipas).map(([u, extensions]) => ({ url: u, facts: { bundleID, extensions: extensions.map(([, name]) => name) } }));
  const stateDir = mkdtempSync(join(tmpdir(), 'extension-pass-'));
  const readIpa = createIpaReader({ fetch, now: clock.now });
  const logged = [];
  const pass = createExtensionTypesPass({ log: (message) => logged.push(message) });
  const run = async () => (await runPasses([pass], { builds, stateDir, config, readIpa, clock })).passes[0];
  const records = () => readPassStore(join(stateDir, 'extension-types.json'));
  return { run, records, fetch, files, clock, stateDir, logged, pass };
}

const kept = ({ extensionPoint, label }) => [extensionPoint, label];

test('it is one of the passes, with its own budget and a .json store', () => {
  assert.ok(PASSES.includes(extensionTypesPass));
  assert.deepEqual([extensionTypesPass.name, extensionTypesPass.store], ['extensionTypes', 'extension-types.json']);
  assert.equal(config.passes[extensionTypesPass.name].maxPerRun, 500);
});

test('one key per real bundle ID and extension folder name, with every verified build holding it, newest first', () => {
  const items = extensionTypesPass.keys([
    { url: url(1), facts: { bundleID: APP, extensions: ['Share', 'Widget'] } },
    { url: url(2), facts: { bundleID: null, extensions: ['Unverified'] } },
    { url: url(3), facts: { bundleID: APP, extensions: [] } },
    { url: url(4), facts: { bundleID: APP } },
    { url: url(5), facts: { bundleID: APP, extensions: ['Share'] } },
    { url: url(6), facts: { bundleID: 'com.example.other', extensions: ['Share'] } },
  ]);
  assert.deepEqual(
    items.map(({ key, url }) => [key, url]),
    [
      [`${APP}/Share`, url(1)],
      [`${APP}/Widget`, url(1)],
      [`${APP}/Share`, url(5)],
      ['com.example.other/Share', url(6)],
    ],
  );
  assert.equal(extensionTypeKey(APP, 'Share'), `${APP}/Share`);
});

test('a new pair: its Info.plist is read and the identifier, label and time are kept', async () => {
  const { run, records, clock, stateDir } = setup({
    [url(1)]: [
      ['PlugIns', 'Widget', widget],
      ['PlugIns', 'Share', xml('com.apple.share-services')],
      ['Extensions', 'Intents', appIntents],
    ],
  });
  const summary = await run();
  assert.deepEqual([summary.keys, summary.ok, summary.failed], [3, 3, 0]);
  assert.deepEqual(kept(records().get(`${APP}/Widget`)), ['com.apple.widgetkit-extension', 'Widget']);
  assert.deepEqual(kept(records().get(`${APP}/Share`)), ['com.apple.share-services', 'Share']);
  assert.deepEqual(kept(records().get(`${APP}/Intents`)), ['com.apple.appintents-extension', 'Siri']);
  const written = JSON.parse(readFileSync(join(stateDir, 'extension-types.json'), 'utf8'))[`${APP}/Widget`];
  assert.deepEqual(Object.keys(written).sort(), ['checkedAt', 'extensionPoint', 'label', 'status']);
  assert.ok(Date.parse(written.checkedAt) <= clock.t && written.checkedAt.startsWith('2026-12-22'));
});

test('a known pair is skipped, also when a newer IPA holds it', async () => {
  const first = setup({ [url(1)]: [['PlugIns', 'Widget', widget]] });
  await first.run();
  const before = first.fetch.requests.length;
  assert.equal((await first.run()).total, 0);
  assert.equal(first.fetch.requests.length, before);
});

test('a pair is read once, from the newest build holding it', async () => {
  const { run, records, fetch } = setup({
    [url(1)]: [['PlugIns', 'Widget', widget]],
    [url(2)]: [['PlugIns', 'Widget', share]],
  });
  assert.equal((await run()).total, 1);
  assert.equal(records().get(`${APP}/Widget`).label, 'Widget');
  assert.ok(fetch.requests.every((request) => request.url === url(1)));
});

test('a broken plist is retried later', async () => {
  const { run, records, files, clock } = setup({ [url(1)]: [['PlugIns', 'Widget', 'not a plist'], ['PlugIns', 'Share', share]] });
  assert.equal((await run()).failed, 1);
  const record = records().get(`${APP}/Widget`);
  assert.deepEqual([record.status, record.tries], ['failed', 1]);
  assert.match(record.reason, /Info\.plist/);
  assert.equal(records().get(`${APP}/Share`).status, 'ok', 'the other key is not blamed');

  assert.equal((await run()).total, 0, 'not before its retry time');
  clock.t += DAY + 1000;
  files[url(1)] = makeIpa([['PlugIns', 'Widget', widget], ['PlugIns', 'Share', share]]);
  assert.equal((await run()).ok, 1);
  assert.equal(records().get(`${APP}/Widget`).label, 'Widget');
});

test('a plist that is not a dictionary, one over the cap, and a missing one all fail their key', async () => {
  const { run, records } = setup({
    [url(1)]: [
      ['PlugIns', 'List', encodeBplist(['com.apple.share-services'])],
      ['PlugIns', 'Huge', Buffer.alloc(2 * 1024 * 1024, 'x')],
      ['PlugIns', 'Empty', null],
    ],
  });
  assert.equal((await run()).failed, 3);
  assert.match(records().get(`${APP}/List`).reason, /not a dictionary/);
  assert.match(records().get(`${APP}/Huge`).reason, /more than/);
  assert.match(records().get(`${APP}/Empty`).reason, /not in the zip/);
});

test('an unknown identifier is kept as it is, labelled Other and reported once', async () => {
  const unknown = { NSExtension: { NSExtensionPointIdentifier: 'com.apple.something-new' } };
  const { run, records, logged } = setup({ [url(1)]: [['PlugIns', 'A', unknown], ['PlugIns', 'B', unknown], ['PlugIns', 'W', widget]] });
  await run();
  assert.deepEqual(kept(records().get(`${APP}/A`)), ['com.apple.something-new', 'Other']);
  assert.deepEqual(kept(records().get(`${APP}/B`)), ['com.apple.something-new', 'Other']);
  assert.deepEqual(logged, ['extensionTypes: unknown extension point identifier: com.apple.something-new']);
});

test('text that is not shaped like an identifier is stored but never printed', async () => {
  const odd = 'someone@example.com says\n::error::hello';
  const { run, records, logged } = setup({ [url(1)]: [['PlugIns', 'Odd', { NSExtension: { NSExtensionPointIdentifier: odd } }]] });
  await run();
  assert.deepEqual(kept(records().get(`${APP}/Odd`)), [odd, 'Other']);
  assert.deepEqual(logged, ['extensionTypes: unknown extension point identifier: (not shown)']);
});

test('a plist with no usable identifier is read, as Other', async () => {
  const { run, records, logged } = setup({
    [url(1)]: [
      ['PlugIns', 'None', { CFBundleIdentifier: 'x' }],
      ['PlugIns', 'Number', { NSExtension: { NSExtensionPointIdentifier: 3 } }],
      ['PlugIns', 'Long', { NSExtension: { NSExtensionPointIdentifier: 'a'.repeat(300) } }],
    ],
  });
  assert.equal((await run()).ok, 3);
  for (const name of ['None', 'Number', 'Long']) assert.deepEqual(kept(records().get(`${APP}/${name}`)), [null, 'Other']);
  assert.deepEqual(logged, []);
});

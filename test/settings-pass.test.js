// The settings bundles pass (src/settings-pass.js): which builds and bundles count, and the Features read from them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crc32 } from 'node:zlib';
import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { validateConfig } from '../src/config.js';
import { runPasses } from '../src/passes.js';
import { readPassStore } from '../src/pass-store.js';
import { createIpaReader, HostTroubleError } from '../src/ipa-reader.js';
import { describeFileList } from '../src/ipa-contents.js';
import { PASSES } from '../src/pipeline.js';
import { settingsBundlesPass, settingsBundlesOf, MAX_PANE_DEPTH, MAX_PANES, MAX_STRINGS_FILES } from '../src/settings-pass.js';
import { MAX_STRINGS_BYTES } from '../src/strings-file.js';
import { fakeFetch, fakeClock } from './helpers/fake-host.js';
import { buildZip } from './helpers/zip-builder.js';
import { encodeBplist } from './helpers/bplist-builder.js';

const APP = 'Payload/App.app/';
const url = (n) => `https://files.example.com/App${n}.ipa`;
const config = validateConfig({
  aggregateURL: 'https://fastsign.dev/repo.json',
  baseURL: 'https://example.github.io/x',
  identifierPrefix: 'io.github.example.x',
  ipaReads: { concurrency: { default: 2 }, delayMs: 0, timeoutMs: 1000, maxTries: 3 },
  passes: { settingsBundles: { maxPerRun: 100 } },
});

const strings = (pairs) => Object.entries(pairs).map(([key, value]) => `"${key}" = "${value}";\n`).join('');
const plist = (...items) => encodeBplist({ items });
const cell = (label, extra = {}) => ({ cell: 'PSSwitchCell', label, ...extra });
const link = (label, pane) => ({ cell: 'PSLinkCell', label, pane });

/** An IPA holding `files` (path inside the app → content), and the facts a read of its file list would give. */
function ipaWith(files) {
  const entries = [['Info.plist', 'x'], ...Object.entries(files)].map(([path, content]) => ({ name: `${APP}${path}`, data: Buffer.from(content) }));
  const list = entries.map(({ name, data }) => ({ name, crc32: crc32(data), uncompressedSize: data.length }));
  const { libraries, tweakFiles } = describeFileList(list);
  return { zip: buildZip(entries), facts: { libraries, tweakFiles } };
}

/** Runs the pass over IPAs ({ url: ipaWith(…) }) with a fake host, and returns the records and what was asked. */
async function run(ipas, { stateDir = mkdtempSync(join(tmpdir(), 'settings-pass-')), serve = {} } = {}) {
  const fetch = fakeFetch({ ...Object.fromEntries(Object.entries(ipas).map(([u, { zip }]) => [u, zip])), ...serve });
  const clock = fakeClock();
  const builds = Object.entries(ipas).map(([u, { facts }]) => ({ url: u, facts }));
  const readIpa = createIpaReader({ fetch, now: clock.now });
  const result = await runPasses([settingsBundlesPass], { builds, stateDir, config, readIpa, clock });
  const records = [...readPassStore(join(stateDir, settingsBundlesPass.store)).values()];
  return { summary: result.passes[0], records, features: records.map((record) => record.features), fetch, stateDir };
}

const keyOf = (content) => `${crc32(Buffer.from(content))}:${Buffer.from(content).length}`;
const DYLIB = { 'Frameworks/YTLite.dylib': 'lib' };

test('the pass is registered, with its store named after the pass', () => {
  assert.ok(PASSES.includes(settingsBundlesPass));
  assert.equal(settingsBundlesPass.name, 'settingsBundles');
  assert.equal(settingsBundlesPass.store, 'settings-bundles.jsonl');
});

test('a Root.plist gives the labels, translated through the English strings, keyed by the plist', async () => {
  const root = plist({ cell: 'PSGroupCell', label: 'Group' }, cell('BACKGROUND'), cell('Hide Shorts'));
  const { records } = await run({
    [url(1)]: ipaWith({ ...DYLIB, 'YTLite.bundle/Root.plist': root, 'YTLite.bundle/en.lproj/Root.strings': strings({ BACKGROUND: 'Background playback', Other: 'Not a label here' }) }),
  });
  assert.equal(records.length, 1);
  assert.equal(records[0].key, keyOf(root));
  assert.equal(records[0].status, 'ok');
  assert.ok(Date.parse(records[0].checkedAt));
  assert.deepEqual(records[0].features, ['Background playback', 'Hide Shorts']);
});

test('a Root.plist without strings shows its labels as written', async () => {
  const { features } = await run({ [url(1)]: ipaWith({ ...DYLIB, 'YTLite.bundle/Root.plist': plist(cell('Download videos'), cell('HIDE_ADS')) }) });
  assert.deepEqual(features, [['Download videos']]);
});

test('without a Root.plist the features come from the English strings, keyed by all of them in path order', async () => {
  const a = strings({ one: 'Picture in picture', ok: 'OK' });
  const b = strings({ two: 'No ads' });
  const { records } = await run({
    [url(1)]: ipaWith({ 'Frameworks/YouPiP.dylib': 'lib', 'YouPiP.bundle/en.lproj/b.strings': b, 'YouPiP.bundle/en.lproj/a.strings': a }),
  });
  assert.equal(records.length, 1);
  assert.equal(records[0].key, `${keyOf(a)},${keyOf(b)}`);
  assert.deepEqual(records[0].features, ['Picture in picture', 'No ads']);
});

test('Base.lproj is read only when there is no en.lproj', () => {
  const file = (path, n) => ({ path, crc32: n, size: n });
  const facts = (...files) => ({ libraries: ['A.dylib'], tweakFiles: files });
  const both = settingsBundlesOf(facts(file('A.bundle/Base.lproj/x.strings', 1), file('A.bundle/en.lproj/x.strings', 2)));
  assert.deepEqual(both.map((bundle) => [bundle.key, bundle.strings.map((f) => f.path)]), [['2:2', ['A.bundle/en.lproj/x.strings']]]);
  const base = settingsBundlesOf(facts(file('A.bundle/Base.lproj/x.strings', 1)));
  assert.deepEqual(base.map((bundle) => bundle.key), ['1:1']);
});

test('a bundle with neither a Root.plist nor English strings is not a Settings Bundle: nothing is read', async () => {
  const ipa = ipaWith({ ...DYLIB, 'YTLite.bundle/icon.png': 'png', 'YTLite.bundle/fr.lproj/Root.strings': strings({ a: 'Lecture' }) });
  assert.deepEqual(settingsBundlesOf(ipa.facts), []);
  const { summary, records, fetch } = await run({ [url(1)]: ipa });
  assert.equal(summary.keys, 0);
  assert.deepEqual(records, []);
  assert.equal(fetch.requests.length, 0);
});

// The SDK-bundle rule: an untweaked build in the step 02 sample ships ALBBAdress.bundle with a Root.plist.
const SDK = { 'ALBBAdress.bundle/Root.plist': plist(cell('Address picker')), 'ALBBAdress.bundle/en.lproj/Root.strings': strings({ a: 'Province' }) };

test('a build without a tweak dylib gets no Features from an SDK bundle with a Root.plist', async () => {
  const ipa = ipaWith(SDK);
  assert.deepEqual(settingsBundlesOf(ipa.facts), []);
  const { summary, fetch } = await run({ [url(1)]: ipa });
  assert.equal(summary.keys, 0);
  assert.equal(fetch.requests.length, 0);
});

test('a dylib that config ignores is no tweak, and a real tweak beside it is', () => {
  const facts = (...libraries) => ({ libraries, tweakFiles: [{ path: 'ALBBAdress.bundle/Root.plist', crc32: 2, size: 2 }] });
  const ignored = ['zxpluginsinject', 'sideloadbypass'];
  assert.deepEqual(settingsBundlesOf(facts('zxPluginsInject.dylib', 'SideloadBypass2.dylib'), ignored), []);
  assert.equal(settingsBundlesOf(facts('zxPluginsInject.dylib', 'YTLite.dylib'), ignored).length, 1);
});

test('a version 1 record has no tweakFiles and gives no bundles', () => {
  assert.deepEqual(settingsBundlesOf({ libraries: ['YTLite.dylib'] }), []);
  assert.deepEqual(settingsBundlesOf({}), []);
});

test('each distinct Settings Bundle is read once, whatever the IPA', async () => {
  const files = { ...DYLIB, 'YTLite.bundle/Root.plist': plist(cell('No ads')) };
  const { summary, records, fetch } = await run({ [url(1)]: ipaWith(files), [url(2)]: ipaWith(files) });
  assert.equal(summary.keys, 1);
  assert.equal(records.length, 1);
  assert.ok(fetch.requests.every((request) => request.url === url(1)));
});

test('child panes are followed, their labels after the pane that links to them', async () => {
  const { features } = await run({
    [url(1)]: ipaWith({
      ...DYLIB,
      'YTLite.bundle/Root.plist': plist(cell('Root switch'), link('Advanced', 'Advanced'), { cell: 'PSChildPaneSpecifier', label: 'Player', File: 'Player.plist' }),
      'YTLite.bundle/Advanced.plist': plist(cell('Deep switch'), cell('NAMED')),
      'YTLite.bundle/Player.plist': plist(cell('Player switch')),
      'YTLite.bundle/en.lproj/Advanced.strings': strings({ NAMED: 'Named switch' }),
    }),
  });
  assert.deepEqual(features, [['Root switch', 'Advanced', 'Player', 'Deep switch', 'Named switch', 'Player switch']]);
});

test(`child panes past the depth cap (${MAX_PANE_DEPTH}) are not read, and a pane that links back is read once`, async () => {
  const files = { ...DYLIB, 'YTLite.bundle/Root.plist': plist(cell('Level 0'), link('Next', 'Pane1')) };
  for (let depth = 1; depth <= MAX_PANE_DEPTH + 1; depth += 1) {
    files[`YTLite.bundle/Pane${depth}.plist`] = plist(cell(`Level ${depth}`), link('Next', `Pane${depth + 1}`), link('Back', 'Root'));
  }
  const { features } = await run({ [url(1)]: ipaWith(files) });
  const expected = ['Level 0', 'Next', ...Array.from({ length: MAX_PANE_DEPTH }, (_, i) => `Level ${i + 1}`), 'Back'];
  assert.deepEqual([...features[0]].sort(), expected.sort());
});

test(`at most ${MAX_PANES} child panes are read, and a pane outside the bundle, missing or broken is skipped`, async () => {
  const many = Array.from({ length: MAX_PANES + 5 }, (_, i) => `P${String(i).padStart(2, '0')}`);
  const files = {
    ...DYLIB,
    'YTLite.bundle/Root.plist': plist(
      link('Out', '../Other'), link('Gone', 'Gone'), link('Broken', 'Broken'), ...many.map((name) => link(name, name)),
    ),
    'YTLite.bundle/Broken.plist': 'bplist00 not really',
    'Other.plist': plist(cell('Outside')),
  };
  for (const name of many) files[`YTLite.bundle/${name}.plist`] = plist(cell(`In ${name}`));
  const { features, summary } = await run({ [url(1)]: ipaWith(files) });
  assert.equal(summary.ok, 1);
  assert.ok(!features[0].includes('Outside'));
  // Broken takes one of the MAX_PANES reads; Gone and ../Other take none, as the zip has no such file.
  assert.equal(features[0].filter((label) => label.startsWith('In ')).length, MAX_PANES - 1);
});

test('an English strings file over the parser\'s cap is not downloaded, and at most a few files are read', async () => {
  const files = { 'Frameworks/A.dylib': 'lib' };
  files['A.bundle/en.lproj/000-huge.strings'] = strings({ a: 'Too big' }) + ' '.repeat(MAX_STRINGS_BYTES);
  for (let i = 1; i <= MAX_STRINGS_FILES + 2; i += 1) files[`A.bundle/en.lproj/${String(i).padStart(3, '0')}.strings`] = strings({ [`k${i}`]: `Feature ${i}` });
  const { features, summary } = await run({ [url(1)]: ipaWith(files) });
  assert.equal(summary.ok, 1);
  assert.equal(features[0].length, MAX_STRINGS_FILES - 1, 'the huge file is one of the first MAX_STRINGS_FILES');
  assert.equal(features[0][0], 'Feature 1');
});

test('a broken Root.plist fails the key, and no record claims it has no features', async () => {
  const { records, summary } = await run({ [url(1)]: ipaWith({ ...DYLIB, 'YTLite.bundle/Root.plist': 'not a plist' }) });
  assert.equal(summary.failed, 1);
  assert.equal(records[0].status, 'failed');
});

test('a file that no longer matches the facts fails the key, so labels are never stored under another file\'s key', async () => {
  const before = ipaWith({ ...DYLIB, 'YTLite.bundle/Root.plist': plist(cell('Old label')) });
  const after = ipaWith({ ...DYLIB, 'YTLite.bundle/Root.plist': plist(cell('New label')) });
  const { records, summary } = await run({ [url(1)]: { zip: after.zip, facts: before.facts } });
  assert.equal(summary.failed, 1);
  assert.equal(records[0].status, 'failed');
});

test('host trouble during a child pane or strings read is not swallowed', async () => {
  const files = { ...DYLIB, 'YTLite.bundle/Root.plist': plist(link('Next', 'Pane')), 'YTLite.bundle/Pane.plist': plist(cell('Inside')) };
  const { facts } = ipaWith(files);
  const entries = Object.keys(files).map((path) => ({ name: `${APP}${path}` }));
  const ipa = { entries };
  const readFile = async (path) => {
    if (path.endsWith('Pane.plist')) throw new HostTroubleError('HTTP 429', { status: 429 });
    return Buffer.from(files[path]);
  };
  const [item] = settingsBundlesPass.keys([{ url: url(1), facts }]);
  await assert.rejects(settingsBundlesPass.read(item, { readFile, ipa, appFolder: APP }), HostTroubleError);
});

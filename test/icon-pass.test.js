// The app icons pass (src/icon-pass.js): one icon per App, read from the IPA of its newest verified build.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { validateConfig } from '../src/config.js';
import { runPasses } from '../src/passes.js';
import { readPassStore } from '../src/pass-store.js';
import { createIpaReader } from '../src/ipa-reader.js';
import { appIconsPass, iconFileName } from '../src/icon-pass.js';
import { PASSES } from '../src/pipeline.js';
import { MAX_BYTES } from '../src/cgbi.js';
import { fakeFetch, fakeClock } from './helpers/fake-host.js';
import { buildZip } from './helpers/zip-builder.js';
import { cgbiPNG, standardPNG, decodeRows } from './helpers/png-builder.js';

const config = validateConfig({
  aggregateURL: 'https://fastsign.dev/repo.json',
  baseURL: 'https://example.github.io/x',
  identifierPrefix: 'io.github.example.x',
  ipaReads: { concurrency: { default: 2 }, delayMs: 0, timeoutMs: 1000, maxTries: 3 },
});

const url = (n) => `https://files.example.com/App${n}.ipa`;
/** One-row RGBA pictures of unlike pixels, so the wider one is the larger file. */
const picture = (width = 1) => standardPNG([Array.from({ length: width * 4 }, (_, i) => (i * 97 + 13) % 251)]);

/** An IPA holding the given files of its app folder. */
const ipa = (files) =>
  buildZip([
    { name: 'Payload/App.app/Info.plist', data: 'plist' },
    ...Object.entries(files).map(([name, data]) => ({ name: `Payload/App.app/${name}`, data, method: 0 })),
  ]);

/** `apps`: { url: { bundleID, iconFiles, files } }, newest first. */
function setup(apps, { stateDir = mkdtempSync(join(tmpdir(), 'icon-pass-')) } = {}) {
  const fetch = fakeFetch(Object.fromEntries(Object.entries(apps).filter(([, app]) => app.files).map(([u, app]) => [u, ipa(app.files)])));
  const builds = Object.entries(apps).map(([u, { bundleID = 'com.example.app', iconFiles = ['AppIcon60x60'] }]) => ({ url: u, facts: { bundleID, iconFiles } }));
  const clock = fakeClock();
  const readIpa = createIpaReader({ fetch, now: clock.now });
  const run = async () => (await runPasses([appIconsPass], { builds, stateDir, config, readIpa, clock })).passes[0];
  return {
    run,
    fetch,
    clock,
    stateDir,
    records: () => readPassStore(join(stateDir, 'app-icons.json')),
    icon: (bundleID = 'com.example.app') => readFileSync(join(stateDir, 'app-icons', iconFileName(bundleID))),
    icons: () => (existsSync(join(stateDir, 'app-icons')) ? readdirSync(join(stateDir, 'app-icons')).sort() : []),
  };
}

test('the pass is registered, with its budget name and store', () => {
  assert.ok(PASSES.includes(appIconsPass));
  assert.equal(appIconsPass.name, 'appIcons');
  assert.equal(appIconsPass.store, 'app-icons.json');
});

test('each App gets one icon, from the newest verified build, converted to a standard PNG', async () => {
  const altered = cgbiPNG([[30, 20, 10, 255]]); // stored as BGRA
  const { run, records, icon, icons, fetch } = setup({
    [url(1)]: { files: { 'AppIcon60x60@2x.png': altered } },
    [url(2)]: { files: { 'AppIcon60x60@2x.png': picture(9) } },
  });
  const summary = await run();
  assert.deepEqual([summary.keys, summary.ok, summary.failed], [1, 1, 0]);
  assert.deepEqual(decodeRows(icon()), [[10, 20, 30, 255]]);
  assert.ok(!icon().includes('CgBI'));
  assert.deepEqual(icons(), ['com.example.app.png']);
  const record = records().get('com.example.app');
  assert.deepEqual([record.status, record.file, record.url, record.iconFiles], ['ok', 'com.example.app.png', url(1), ['AppIcon60x60']]);
  assert.ok(Date.parse(record.checkedAt));
  assert.ok(!fetch.requests.some((r) => r.url === url(2)), 'the older build is not opened');
});

test('the largest iPhone icon the names point at is taken; iPad and unnamed pictures are not', async () => {
  const { run, icon } = setup({
    [url(1)]: {
      iconFiles: ['AppIcon20x20', 'AppIcon60x60.png'],
      files: {
        'AppIcon20x20@2x.png': picture(2),
        'AppIcon60x60@2x.png': picture(3),
        'AppIcon60x60@3x~iphone.png': picture(4),
        'AppIcon60x60@3x~ipad.png': picture(20),
        'AppIcon76x76@2x.png': picture(30),
        'Sub/AppIcon60x60@3x.png': picture(40),
        'LaunchImage.png': picture(50),
      },
    },
  });
  await run();
  assert.deepEqual(icon(), picture(4));
});

test('an icon only in Assets.car gives no icon and no error, and is not looked for again', async () => {
  const { run, records, icons } = setup({ [url(1)]: { files: { 'Assets.car': 'compiled' } } });
  const summary = await run();
  assert.deepEqual([summary.ok, summary.failed, summary.unreadable], [1, 0, 0]);
  assert.equal(records().get('com.example.app').file, null);
  assert.deepEqual(icons(), []);
  assert.equal((await run()).total, 0);
});

test('a picture that cannot be converted is passed over for the next largest; with none, no icon', async () => {
  const good = setup({ [url(1)]: { files: { 'AppIcon60x60@3x.png': 'not a PNG, though long enough to be the largest one here'.repeat(3), 'AppIcon60x60@2x.png': picture() } } });
  await good.run();
  assert.deepEqual(good.icon(), picture());

  const none = setup({ [url(1)]: { files: { 'AppIcon60x60@3x.png': '<svg onload="alert(1)"/>' } } });
  const summary = await none.run();
  assert.deepEqual([summary.ok, summary.failed], [1, 0]);
  assert.deepEqual(none.icons(), []);
});

test('a picture over the converter\'s cap is not downloaded', async () => {
  const { run, icon, fetch } = setup({ [url(1)]: { files: { 'AppIcon60x60@3x.png': Buffer.alloc(MAX_BYTES + 1), 'AppIcon60x60@2x.png': picture() } } });
  await run();
  assert.deepEqual(icon(), picture());
  const asked = fetch.requests.map((r) => /bytes=(\d+)-(\d+)/.exec(r.range ?? '')).filter(Boolean).reduce((sum, [, a, b]) => sum + (b - a + 1), 0);
  assert.ok(asked < MAX_BYTES, `${asked} bytes asked for`);
});

test('an icon name is only ever looked up in the zip, never on disk', async () => {
  const { run, icons } = setup({ [url(1)]: { iconFiles: ['../../outside', 'a/b'], files: { 'AppIcon60x60.png': picture() } } });
  assert.equal((await run()).ok, 1);
  assert.deepEqual(icons(), []);
});

test('a bundle ID that is no safe file name is left alone', async () => {
  for (const bundleID of ['../escape', 'a/b', 'a\\b', 'con', 'CON.example.app', 'lpt1.x', '.hidden', 'a b', 'x'.repeat(200), 'a:b']) {
    assert.equal(iconFileName(bundleID), null, bundleID);
    const { run, fetch } = setup({ [url(1)]: { bundleID, files: { 'AppIcon60x60.png': picture() } } });
    assert.equal((await run()).keys, 0, bundleID);
    assert.equal(fetch.requests.length, 0);
  }
  assert.equal(iconFileName('com.example.app_2-x'), 'com.example.app_2-x.png');
});

test('bundle IDs differing only in case get file names that differ without regard to case', () => {
  const names = ['com.example.app', 'com.example.App', 'com.Example.app'].map(iconFileName);
  assert.equal(new Set(names.map((name) => name.toLowerCase())).size, 3);
  assert.match(names[1], /^com\.example\.app~[0-9a-f]{8}\.png$/);
  assert.equal(iconFileName('com.example.App'), names[1], 'the same every time');
});

test('changed iconFiles are read again; unchanged ones, in any order, are not', async () => {
  const first = setup({ [url(1)]: { iconFiles: ['AppIcon60x60', 'AppIcon76x76'], files: { 'AppIcon60x60.png': picture(1) } } });
  await first.run();
  const same = setup({ [url(2)]: { iconFiles: ['AppIcon76x76', 'AppIcon60x60'], files: { 'AppIcon60x60.png': picture(2) } } }, { stateDir: first.stateDir });
  assert.equal((await same.run()).total, 0);

  const changed = setup({ [url(3)]: { iconFiles: ['NewIcon'], files: { 'NewIcon.png': picture(3) } } }, { stateDir: first.stateDir });
  assert.equal((await changed.run()).ok, 1);
  assert.deepEqual(changed.icon(), picture(3));
  assert.deepEqual(changed.records().get('com.example.app').iconFiles, ['NewIcon']);
});

test('a re-read that finds no icon keeps the one already stored', async () => {
  const first = setup({ [url(1)]: { files: { 'AppIcon60x60.png': picture() } } });
  await first.run();
  const newer = setup({ [url(2)]: { iconFiles: ['NewIcon'], files: { 'Assets.car': 'compiled' } } }, { stateDir: first.stateDir });
  assert.equal((await newer.run()).ok, 1);
  assert.equal(newer.records().get('com.example.app').file, 'com.example.app.png');
  assert.deepEqual(newer.icon(), picture());
});

test('a newest build with no icon names asks for no icon, and builds read before the names were kept are passed over', async () => {
  const none = setup({ [url(1)]: { iconFiles: [], files: {} }, [url(2)]: { files: { 'AppIcon60x60.png': picture() } } });
  assert.equal((await none.run()).keys, 0);

  const stateDir = mkdtempSync(join(tmpdir(), 'icon-pass-'));
  const fetch = fakeFetch({ [url(2)]: ipa({ 'AppIcon60x60.png': picture() }) });
  const builds = [
    { url: url(1), facts: { bundleID: 'com.example.app' } }, // version 1: no iconFiles
    { url: url(3), facts: { bundleID: null, iconFiles: null } }, // unchecked
    { url: url(2), facts: { bundleID: 'com.example.app', iconFiles: ['AppIcon60x60'] } },
  ];
  const clock = fakeClock();
  const result = await runPasses([appIconsPass], { builds, stateDir, config, readIpa: createIpaReader({ fetch, now: clock.now }), clock });
  assert.equal(result.passes[0].ok, 1);
});

test('when the newest build cannot be read, an older one gives the icon, and it is not asked for again', async () => {
  // The newest build's IPA is gone (404), and it names another icon than the older one.
  const apps = { [url(1)]: { iconFiles: ['NewIcon'] }, [url(2)]: { iconFiles: ['OldIcon'], files: { 'OldIcon.png': picture() } } };
  const { run, records, icon, fetch, clock } = setup(apps);
  assert.equal((await run()).failed, 1);
  assert.equal(records().get('com.example.app').status, 'failed');

  clock.t += 2 * 24 * 60 * 60_000;
  assert.equal((await run()).ok, 1, 'the next try goes to the older build');
  assert.deepEqual(icon(), picture());
  assert.equal(records().get('com.example.app').url, url(2));

  const before = fetch.requests.length;
  clock.t += 30 * 24 * 60 * 60_000;
  assert.equal((await run()).total, 0);
  assert.equal(fetch.requests.length, before);
});

// The app icons pass (src/icon-pass.js): one icon per bundle ID and Fingerprint, read from the IPA of its newest verified
// build.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { crc32 } from 'node:zlib';
import { validateConfig } from '../src/config.js';
import { runPasses } from '../src/passes.js';
import { readPassStore, writePassStore } from '../src/pass-store.js';
import { createIpaReader } from '../src/ipa-reader.js';
import { appIconsPass } from '../src/icon-pass.js';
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

/** What the stored file of a picture is called: the CRC32 and size the zip's file list gives for it. */
const nameOf = (data) => `${crc32(data)}-${Buffer.byteLength(data)}.png`;
/** The key of a build with no tweak library and no extension. */
const KEY = 'com.example.app|none|noext';

/** `apps`: { url: { bundleID, iconFiles, libraries, extensions, files } }, newest first. */
function setup(apps, { stateDir = mkdtempSync(join(tmpdir(), 'icon-pass-')), settings = config } = {}) {
  const fetch = fakeFetch(Object.fromEntries(Object.entries(apps).filter(([, app]) => app.files).map(([u, app]) => [u, ipa(app.files)])));
  const builds = Object.entries(apps).map(([u, { bundleID = 'com.example.app', iconFiles = ['AppIcon60x60'], libraries = [], extensions = [] }]) => ({ url: u, facts: { bundleID, iconFiles, libraries, extensions } }));
  const clock = fakeClock();
  const readIpa = createIpaReader({ fetch, now: clock.now });
  const run = async () => (await runPasses([appIconsPass], { builds, stateDir, config: settings, readIpa, clock })).passes[0];
  const records = () => readPassStore(join(stateDir, 'app-icons.json'));
  return {
    run,
    fetch,
    clock,
    stateDir,
    records,
    icon: (key = KEY) => readFileSync(join(stateDir, 'app-icons', records().get(key).file)),
    icons: () => (existsSync(join(stateDir, 'app-icons')) ? readdirSync(join(stateDir, 'app-icons')).sort() : []),
  };
}

test('the pass is registered, with its budget name and store', () => {
  assert.ok(PASSES.includes(appIconsPass));
  assert.equal(appIconsPass.name, 'appIcons');
  assert.equal(appIconsPass.store, 'app-icons.json');
});

test('each bundle ID and Fingerprint gets one icon, from the newest verified build, converted to a standard PNG', async () => {
  const altered = cgbiPNG([[30, 20, 10, 255]]); // stored as BGRA
  const { run, records, icon, icons, fetch } = setup({
    [url(1)]: { files: { 'AppIcon60x60@2x.png': altered } },
    [url(2)]: { files: { 'AppIcon60x60@2x.png': picture(9) } },
  });
  const summary = await run();
  assert.deepEqual([summary.keys, summary.ok, summary.failed], [1, 1, 0]);
  assert.deepEqual(decodeRows(icon()), [[10, 20, 30, 255]]);
  assert.ok(!icon().includes('CgBI'));
  assert.deepEqual(icons(), [nameOf(altered)], 'named after the picture in the zip, not the converted one');
  assert.deepEqual([...records().keys()], [KEY]);
  const record = records().get(KEY);
  assert.deepEqual([record.status, record.file, record.url, record.iconFiles], ['ok', nameOf(altered), url(1), ['AppIcon60x60']]);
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
  assert.equal(records().get(KEY).file, null);
  assert.deepEqual(icons(), []);
  assert.equal((await run()).total, 0);
});

test('a picture that cannot be converted is passed over for the next largest; with none, no icon', async () => {
  const good = setup({ [url(1)]: { files: { 'AppIcon60x60@3x.png': 'not a PNG, though long enough to be the largest one here'.repeat(3), 'AppIcon60x60@2x.png': picture() } } });
  await good.run();
  assert.deepEqual(good.icon(), picture());
  assert.deepEqual(good.icons(), [nameOf(picture())], 'named after the picture that was used');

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

test('a bundle ID with characters no bundle ID has is left alone, so none can fake another\'s key', async () => {
  for (const bundleID of ['../escape', 'a/b', 'a\\b', 'com.example.app|none', '.hidden', 'a b', 'x'.repeat(200), 'a:b', null]) {
    const { run, fetch } = setup({ [url(1)]: { bundleID, files: { 'AppIcon60x60.png': picture() } } });
    assert.equal((await run()).keys, 0, String(bundleID));
    assert.equal(fetch.requests.length, 0);
  }
});

test('changed iconFiles are read again; unchanged ones, in any order, are not', async () => {
  const first = setup({ [url(1)]: { iconFiles: ['AppIcon60x60', 'AppIcon76x76'], files: { 'AppIcon60x60.png': picture(1) } } });
  await first.run();
  const same = setup({ [url(2)]: { iconFiles: ['AppIcon76x76', 'AppIcon60x60'], files: { 'AppIcon60x60.png': picture(2) } } }, { stateDir: first.stateDir });
  assert.equal((await same.run()).total, 0);

  const changed = setup({ [url(3)]: { iconFiles: ['NewIcon'], files: { 'NewIcon.png': picture(3) } } }, { stateDir: first.stateDir });
  assert.equal((await changed.run()).ok, 1);
  assert.deepEqual(changed.icon(), picture(3));
  assert.deepEqual(changed.records().get(KEY).iconFiles, ['NewIcon']);
  assert.deepEqual(changed.icons(), [nameOf(picture(3))], 'the picture no record names any more is deleted');
});

test('a re-read that finds no icon keeps the one already stored', async () => {
  const first = setup({ [url(1)]: { files: { 'AppIcon60x60.png': picture() } } });
  await first.run();
  const newer = setup({ [url(2)]: { iconFiles: ['NewIcon'], files: { 'Assets.car': 'compiled' } } }, { stateDir: first.stateDir });
  assert.equal((await newer.run()).ok, 1);
  assert.equal(newer.records().get(KEY).file, nameOf(picture()));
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
  assert.equal(records().get(KEY).status, 'failed');

  clock.t += 2 * 24 * 60 * 60_000;
  assert.equal((await run()).ok, 1, 'the next try goes to the older build');
  assert.deepEqual(icon(), picture());
  assert.equal(records().get(KEY).url, url(2));

  const before = fetch.requests.length;
  clock.t += 30 * 24 * 60 * 60_000;
  assert.equal((await run()).total, 0);
  assert.equal(fetch.requests.length, before);
});

// ---- The key and the file name -----------------------------------------------

test('builds of one bundle ID with different Fingerprints get a record and a file each', async () => {
  const { run, records, icon, icons } = setup({
    [url(1)]: { libraries: ['RyukGram.dylib'], files: { 'AppIcon60x60.png': picture(1) } },
    [url(2)]: { libraries: ['Theta.dylib'], files: { 'AppIcon60x60.png': picture(2) } },
    [url(3)]: { libraries: ['Theta.dylib'], extensions: ['Widget'], files: { 'AppIcon60x60.png': picture(3) } },
  });
  assert.equal((await run()).ok, 3);
  assert.deepEqual([...records().keys()].sort(), ['com.example.app|ryukgram|noext', 'com.example.app|theta|ext', 'com.example.app|theta|noext']);
  assert.deepEqual(icon('com.example.app|ryukgram|noext'), picture(1));
  assert.deepEqual(icon('com.example.app|theta|noext'), picture(2));
  assert.deepEqual(icon('com.example.app|theta|ext'), picture(3));
  assert.equal(icons().length, 3);
});

test('a library in ignoredLibraries is left out of the key, and changing the list reads the icon again', async () => {
  const apps = { [url(1)]: { libraries: ['Theta.dylib', 'libsubstrate.dylib'], files: { 'AppIcon60x60.png': picture() } } };
  const first = setup(apps);
  await first.run();
  assert.deepEqual([...first.records().keys()], ['com.example.app|libsubstrate+theta|noext']);

  const ignoring = setup(apps, { stateDir: first.stateDir, settings: { ...config, ignoredLibraries: ['libsubstrate'] } });
  assert.equal((await ignoring.run()).ok, 1);
  assert.ok(ignoring.records().has('com.example.app|theta|noext'));
  assert.equal(ignoring.icons().length, 1);
});

test('keys whose pictures are the same file share one stored PNG, which is written once', async () => {
  const same = picture(5);
  const apps = {
    [url(1)]: { bundleID: 'com.example.one', files: { 'AppIcon60x60.png': same } },
    [url(2)]: { bundleID: 'com.example.two', files: { 'AppIcon60x60.png': same } },
  };
  const both = setup(apps);
  assert.equal((await both.run()).ok, 2);
  assert.deepEqual(both.icons(), [nameOf(same)]);
  assert.deepEqual([...both.records().values()].map((record) => record.file), [nameOf(same), nameOf(same)]);

  // A file of that name is left as it is: a marker put there is still there after the next key asks for it.
  const stateDir = mkdtempSync(join(tmpdir(), 'icon-pass-'));
  mkdirSync(join(stateDir, 'app-icons'));
  writeFileSync(join(stateDir, 'app-icons', nameOf(same)), 'marker');
  const kept = setup({ [url(1)]: apps[url(1)] }, { stateDir });
  await kept.run();
  assert.equal(kept.records().get('com.example.one|none|noext').file, nameOf(same));
  assert.equal(readFileSync(join(stateDir, 'app-icons', nameOf(same)), 'utf8'), 'marker');
});

test('a picture that is not the one the file list described is not stored under its name', async () => {
  const listed = picture(3);
  const data = ipa({ 'AppIcon60x60.png': listed });
  // The file is stored uncompressed, so one changed byte of it no longer matches the list's CRC32.
  data[data.indexOf(listed) + listed.length - 1] ^= 1;
  const stateDir = mkdtempSync(join(tmpdir(), 'icon-pass-'));
  const clock = fakeClock();
  const readIpa = createIpaReader({ fetch: fakeFetch({ [url(1)]: data }), now: clock.now });
  const builds = [{ url: url(1), facts: { bundleID: 'com.example.app', iconFiles: ['AppIcon60x60'] } }];
  const result = await runPasses([appIconsPass], { builds, stateDir, config, readIpa, clock });
  assert.equal(result.passes[0].unreadable + result.passes[0].failed, 1);
  assert.ok(!existsSync(join(stateDir, 'app-icons')));
});

// ---- Records and files from before --------------------------------------------

test('records keyed by bundle ID alone and files no record names are removed, and the new keys are read within the budget', async () => {
  const stateDir = mkdtempSync(join(tmpdir(), 'icon-pass-'));
  const old = (key, fields) => [key, { key, status: 'ok', checkedAt: '2026-12-01T00:00:00.000Z', url: url(9), iconFiles: ['AppIcon60x60'], ...fields }];
  writePassStore(join(stateDir, 'app-icons.json'), new Map([
    old('com.example.app', { file: 'com.example.app.png' }),
    old('com.example.App', { file: 'com.example.app~0123abcd.png' }),
    old('com.example.gone', { status: 'failed', file: null }),
  ]));
  mkdirSync(join(stateDir, 'app-icons'));
  for (const name of ['com.example.app.png', 'com.example.app~0123abcd.png', 'orphan.png']) writeFileSync(join(stateDir, 'app-icons', name), picture(8));

  const { run, records, icons } = setup(
    {
      [url(1)]: { files: { 'AppIcon60x60.png': picture(1) } },
      [url(2)]: { bundleID: 'com.example.two', files: { 'AppIcon60x60.png': picture(2) } },
    },
    { stateDir, settings: { ...config, passes: { ...config.passes, appIcons: { maxPerRun: 1 } } } },
  );
  const first = await run();
  assert.deepEqual([first.ok, first.overBudget], [1, 1]);
  assert.deepEqual([...records().keys()], [KEY]);
  assert.deepEqual(icons(), [nameOf(picture(1))]);

  assert.equal((await run()).ok, 1);
  assert.deepEqual(icons(), [nameOf(picture(1)), nameOf(picture(2))].sort());
});

// ---- The tint -----------------------------------------------------------------

const red = standardPNG([[220, 20, 30, 255]]);

test('the tidy step keeps the tint of each stored icon in its record', async () => {
  const { run, records } = setup({ [url(1)]: { files: { 'AppIcon60x60.png': red } } });
  await run();
  assert.equal(records().get(KEY).tint, 'dc141e');
});

test('a record from before tints gets one from the stored file, with nothing downloaded', async () => {
  const stateDir = mkdtempSync(join(tmpdir(), 'icon-pass-'));
  const record = (key, fields) => [key, { key, status: 'ok', checkedAt: '2026-12-01T00:00:00.000Z', url: url(1), iconFiles: ['AppIcon60x60'], ...fields }];
  writePassStore(join(stateDir, 'app-icons.json'), new Map([
    record(KEY, { file: '1-68.png' }),
    record('com.example.broken|none|noext', { file: '2-68.png' }),
    record('com.example.lost|none|noext', { file: '3-68.png' }),
    record('com.example.none|none|noext', { file: null }),
  ]));
  mkdirSync(join(stateDir, 'app-icons'));
  writeFileSync(join(stateDir, 'app-icons', '1-68.png'), red);
  writeFileSync(join(stateDir, 'app-icons', '2-68.png'), 'broken');

  const { run, records, fetch } = setup({ [url(1)]: { files: { 'AppIcon60x60.png': picture() } } }, { stateDir });
  assert.equal((await run()).total, 0);
  assert.equal(fetch.requests.length, 0);
  assert.deepEqual([...records().values()].map((r) => [r.key.split('|')[0], r.tint]).sort(), [
    ['com.example.app', 'dc141e'],
    ['com.example.broken', null],
    ['com.example.lost', undefined],
    ['com.example.none', undefined],
  ]);
  assert.equal(records().get(KEY).checkedAt, '2026-12-01T00:00:00.000Z');
});

test('a tint is worked out again only when the file changes', async () => {
  const first = setup({ [url(1)]: { files: { 'AppIcon60x60.png': red } } });
  await first.run();
  const file = join(first.stateDir, 'app-icons', first.records().get(KEY).file);
  writeFileSync(file, standardPNG([[20, 60, 200, 255]]));
  await first.run();
  assert.equal(first.records().get(KEY).tint, 'dc141e', 'the same file is not looked at again');

  const changed = setup({ [url(2)]: { iconFiles: ['NewIcon'], files: { 'NewIcon.png': standardPNG([[20, 160, 60, 255]]) } } }, { stateDir: first.stateDir });
  await changed.run();
  assert.equal(changed.records().get(KEY).tint, '14a03c');
});

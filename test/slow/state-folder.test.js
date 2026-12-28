// The state folder of `build` and `seed` (--state), and the build's refusal to run without the Variant registry.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { main } from '../../src/cli.js';
import { validateConfig } from '../../src/config.js';
import { runBuild } from '../../src/pipeline.js';
import { tilePNG } from '../../src/icons.js';
import { fakeFetch, fakeClock, makeIpa } from '../helpers/fake-host.js';

const config = validateConfig({
  aggregateURL: 'https://fastsign.dev/repo.json',
  baseURL: 'https://example.github.io/ipa-sources',
  identifierPrefix: 'io.github.example.ipa-sources',
  stripDescriptionPatterns: [],
  ipaReads: { maxPerRun: 1000, concurrency: { default: 2 }, delayMs: 0, timeoutMs: 5000, maxTries: 3 },
});
const sourcesFile = { sources: [] };
const temp = (prefix) => mkdtempSync(join(tmpdir(), prefix));

// One Entry from a developer's own GitHub releases, so the run also keeps an avatar.
const ipaURL = 'https://github.com/utmapp/UTM/releases/download/v4.6.4/UTM.ipa';
const aggregate = JSON.stringify({
  apps: [{ name: 'UTM', bundleIdentifier: 'com.utmapp.UTM', developerName: 'osy', localizedDescription: 'Virtual machines.', iconURL: 'https://example.com/icon.png', version: '4.6.4', versionDate: '2024-03-01', size: 1000, downloadURL: ipaURL }],
});

// `config.aggregateURL` is also the URL in the real config.json, so the CLI tests can use this too.
function network() {
  return fakeFetch({
    [config.aggregateURL]: () => new Response(aggregate, { status: 200 }),
    [ipaURL]: makeIpa({ bundleID: 'com.utmapp.UTM', version: '4.6.4' }),
    'https://github.com/utmapp.png?size=256': tilePNG('U', 'avatar'),
  });
}

const build = (options) => runBuild({ config, sourcesFile, fetch: network(), clock: fakeClock(), ...options });

const sharded = (folder) => [...'0123456789abcdef'].map((digit) => `${folder}/${digit}.jsonl`);
const STATE_FILES = ['app-icons.json', 'avatars/avatars.json', 'avatars/github-utmapp.png', ...sharded('entry-archive'), 'extension-types.json', 'hosts.json', ...sharded('ipa-facts'), 'settings-bundles.jsonl', 'tweak-files.jsonl', 'upstreams.json', 'variants.json'];

/** Every file under `dir`, as sorted paths relative to it. */
const files = (dir) => readdirSync(dir, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => join(entry.parentPath, entry.name).slice(dir.length + 1).replaceAll('\\', '/'))
  .sort();

/** A publish folder that was built before: the site has its index.json. */
function publishedBefore() {
  const out = temp('publish-');
  mkdirSync(join(out, 'site'), { recursive: true });
  writeFileSync(join(out, 'site', 'index.json'), JSON.stringify({ aggregate: { entries: 1 }, sources: [] }));
  return out;
}

test('a first build into an empty folder runs, and by default keeps its state in <out>/_state', async () => {
  const out = temp('publish-');
  await build({ out });
  assert.deepEqual(files(join(out, '_state')), STATE_FILES);
  assert.deepEqual(readdirSync(out).sort(), ['_state', 'site']);
});

test('a custom state folder holds every state file, is read back, and <out> gets only site/ and wrangler.jsonc', async () => {
  const out = temp('publish-');
  const stateDir = join(temp('state-'), 'not-there-yet');
  const deployDir = temp('deploy-');
  writeFileSync(join(deployDir, 'wrangler.jsonc'), '{}');
  const first = await build({ out, stateDir, deployDir });
  assert.equal(first.run.inspection.ok, 1);
  assert.deepEqual(files(stateDir), STATE_FILES);
  assert.deepEqual(readdirSync(out).sort(), ['site', 'wrangler.jsonc']);
  assert.ok(first.run.repoSizeBytes > 0);

  const fetch = network();
  const second = await build({ out, stateDir, deployDir, fetch });
  assert.equal(second.run.inspection.total, 0, 'the facts store came from the state folder');
  assert.equal(second.run.newVariants.length, 0, 'and so did the Variant registry');
  // The App Store lookup failed in the first run, so it is asked again.
  assert.deepEqual(fetch.requests.map((r) => r.url).filter((url) => !url.startsWith('https://itunes.apple.com/')), [config.aggregateURL], 'and the avatar');
  assert.deepEqual(readdirSync(out).sort(), ['site', 'wrangler.jsonc']);
});

for (const custom of [false, true]) {
  test(`no variants.json but a published site/index.json stops the build before anything (${custom ? 'custom' : 'default'} state folder)`, async () => {
    const out = publishedBefore();
    const stateDir = custom ? join(temp('state-'), 'empty') : join(out, '_state');
    const index = readFileSync(join(out, 'site', 'index.json'), 'utf8');
    const fetch = network();
    await assert.rejects(build({ out, fetch, ...(custom && { stateDir }) }), (error) => {
      assert.match(error.message, /variants\.json/);
      assert.ok(error.message.includes(stateDir), error.message);
      return true;
    });
    assert.deepEqual(fetch.requests, [], 'no IPA, and nothing else, was read');
    assert.equal(existsSync(stateDir), false);
    assert.deepEqual(files(out), ['site/index.json']);
    assert.equal(readFileSync(join(out, 'site', 'index.json'), 'utf8'), index);
  });
}

function capture() {
  const lines = [];
  return { lines, out: (line) => lines.push(line), err: (line) => lines.push(line) };
}

test('build --state keeps the state there; a wrong folder on the next build exits 1', async () => {
  const out = temp('publish-');
  const state = temp('state-');
  const args = (dir) => ['build', '--out', out, '--state', dir, '--budget', '0'];
  assert.equal(await main(args(state), { ...capture(), fetch: network() }), 0);
  assert.ok(existsSync(join(state, 'variants.json')));
  assert.equal(existsSync(join(out, '_state')), false);

  const wrong = temp('wrong-');
  const io = capture();
  const fetch = network();
  assert.equal(await main(args(wrong), { ...io, fetch }), 1);
  assert.match(io.lines.join('\n'), /^Error: No variants\.json/m);
  assert.deepEqual(fetch.requests, []);
});

test('seed keeps its state in .cache/_state unless --state names another folder', async () => {
  const missing = join(tmpdir(), 'no-such-aggregate.json'); // stops the seed right after the merge step
  const seen = [];
  const download = ({ stateDir }) => { seen.push(stateDir); return { downloaded: 0, records: 0 }; };
  const state = temp('state-');
  const io = () => ({ ...capture(), download, env: { BACKEND_REPO: 'owner/backend' } });
  await main(['seed', '--aggregate', missing], io());
  await main(['seed', '--aggregate', missing, '--state', state], io());
  assert.deepEqual(seen, [fileURLToPath(new URL('../../.cache/_state', import.meta.url)), resolve(state)]);
});

test('seed --state is where the reading itself keeps its files', async () => {
  // A plain file cannot hold a facts store, so the seed fails on it and names it.
  const notAFolder = join(temp('state-'), 'file');
  writeFileSync(notAFolder, '');
  const saved = join(temp('aggregate-'), 'repo.json');
  writeFileSync(saved, aggregate);
  const io = capture();
  assert.equal(await main(['seed', '--no-download', '--aggregate', saved, '--state', notAFolder], io), 1);
  assert.ok(io.lines.join('\n').includes(notAFolder), io.lines.join('\n'));
});

test('help lists --state for build and seed', async () => {
  const io = capture();
  await main(['--help'], io);
  const help = io.lines.join('\n');
  for (const section of [/build options:[\s\S]*?\n\n/, /seed options:[\s\S]*?\n\n/]) assert.match(help.match(section)[0], /--state <dir>/);
});

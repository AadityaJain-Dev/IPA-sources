// The maintainer's Variant overrides, kept in variant-overrides.json and passed to the build.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { main } from '../../src/cli.js';
import { validateConfig } from '../../src/config.js';
import { runBuild } from '../../src/pipeline.js';
import { fakeFetch, fakeClock, makeIpa } from '../helpers/fake-host.js';

// `aggregateURL` is also the URL in the real config.json, which the CLI reads.
const config = validateConfig({
  aggregateURL: 'https://fastsign.dev/repo.json',
  baseURL: 'https://example.github.io/ipa-sources',
  identifierPrefix: 'io.github.example.ipa-sources',
  ipaReads: { maxPerRun: 1000, concurrency: { default: 2 }, delayMs: 0, timeoutMs: 5000, maxTries: 3 },
});
const sourcesFile = { sources: [{ slug: 'a', name: '@a', kind: 'telegram', match: [{ telegram: 'a' }] }] };
const temp = (prefix) => mkdtempSync(join(tmpdir(), prefix));

// Two builds of one App with different tweak libraries, so two Fingerprints.
const builds = [['1.0', 'One.dylib'], ['2.0', 'Two.dylib']].map(([version, library]) => ({
  entry: { name: `Example ${library}`, bundleIdentifier: 'com.example.app', version, versionDate: '2026-12-10', iconURL: 'https://source.example/icon.png', downloadURL: `https://fastsign.dev/d/token/a/${version}.ipa`, developerName: 'Dev' },
  ipa: makeIpa({ bundleID: 'com.example.app', version, libraries: [library] }),
}));
const MERGE = [{ source: 'a', bundleID: 'com.example.app', merge: ['one|noext', 'two|noext'] }];

function network() {
  const files = { [config.aggregateURL]: () => new Response(JSON.stringify({ apps: builds.map((b) => b.entry) }), { status: 200 }) };
  for (const b of builds) files[b.entry.downloadURL] = b.ipa;
  return fakeFetch(files);
}

/** The versions of each app in Source a's Source File. */
const versions = (out) => JSON.parse(readFileSync(join(out, 'site', 'sources', 'a.json'), 'utf8')).apps
  .map((app) => app.versions.map((v) => v.version).sort())
  .sort();

/** Runs the `build` command on a repository folder holding the maintainer's files; `overrides` is variant-overrides.json's text. */
async function cliBuild(overrides) {
  const root = temp('root-');
  writeFileSync(join(root, 'sources.json'), JSON.stringify(sourcesFile));
  writeFileSync(join(root, 'trust.json'), '{}');
  if (overrides !== undefined) writeFileSync(join(root, 'variant-overrides.json'), overrides);
  const out = temp('publish-');
  const lines = [];
  const io = { out: (line) => lines.push(line), err: (line) => lines.push(line), fetch: network(), root };
  const code = await main(['build', '--out', out], io);
  return { code, out, output: lines.join('\n') };
}

test('variantOverrides given to runBuild merge two Fingerprints into one Variant', async () => {
  const separate = temp('publish-');
  await runBuild({ config, out: separate, sourcesFile, fetch: network(), clock: fakeClock() });
  assert.deepEqual(versions(separate), [['1.0'], ['2.0']]);

  const merged = temp('publish-');
  await runBuild({ config, out: merged, sourcesFile, variantOverrides: MERGE, fetch: network(), clock: fakeClock() });
  assert.deepEqual(versions(merged), [['1.0', '2.0']]);
});

test('build reads the overrides from variant-overrides.json', async () => {
  const { code, out, output } = await cliBuild(JSON.stringify(MERGE));
  assert.equal(code, 0, output);
  assert.deepEqual(versions(out), [['1.0', '2.0']]);
});

test('build without a variant-overrides.json has no overrides', async () => {
  const { code, out, output } = await cliBuild();
  assert.equal(code, 0, output);
  assert.deepEqual(versions(out), [['1.0'], ['2.0']]);
});

test('build fails on a variant-overrides.json that is not a list of overrides', async () => {
  for (const [text, message] of [['{}', /must be a list/], ['null', /must be a list/], ['[{ "source": "a" }]', /"merge" or "split"/]]) {
    const { code, output } = await cliBuild(text);
    assert.equal(code, 1, text);
    assert.match(output, message);
  }
});

// The bytes the fixture build publishes. Taken before the Collect step, which must not change them
// (docs/design.md "Pipeline", "Collect").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { validateConfig } from '../../src/config.js';
import { runBuild } from '../../src/pipeline.js';
import { fakeFetch, fakeClock, makeIpa } from '../helpers/fake-host.js';

const NOW = Date.parse('2026-12-22T03:00:00Z');
// Regenerate only for an intended change of the output:
// UPDATE_SNAPSHOT=1 node --test test/slow/collect-snapshot.test.js
const SNAPSHOT = new URL('../fixtures/collect.snapshot.json', import.meta.url);
/** Top-level Source File fields that describe the Source itself, not what was collected. */
const NOT_COMPARED = ['description', 'tintColor'];

const temp = () => mkdtempSync(join(tmpdir(), 'collect-snapshot-'));
const fixtureText = readFileSync(new URL('../fixtures/repo.json', import.meta.url), 'utf8');
const config = validateConfig({
  aggregateURL: 'https://fastsign.dev/repo.json',
  baseURL: 'https://example.github.io/ipa-sources',
  identifierPrefix: 'io.github.example.ipa-sources',
  stripDescriptionPatterns: ['\\s*Get pinged when any of your tweaks update\\. Free on Discord:\\s*https://discord\\.gg/mnJjP5qJRC\\s*$'],
  ipaReads: { maxPerRun: 1000, concurrency: { default: 2 }, delayMs: 0, timeoutMs: 5000, maxTries: 3 },
  ignoredLibraries: ['libsubstrate'],
  makers: ['ipavault'],
});
// Their own Sources, so a change to sources.json does not change the snapshot.
const sourcesFile = {
  sources: [
    { slug: 'ipavault', name: '@ipavault', kind: 'telegram', match: [{ telegram: 'ipavault' }] },
    { slug: 'kamohacks', name: '@kamohacks', kind: 'telegram', match: [{ telegram: 'kamohacks' }] },
    { slug: 'apptesters', name: 'AppTesters', kind: 'repository', match: [{ github: 'apptesters-org/AppTesters_Repo' }] },
    { slug: 'tubevault', name: 'TubeVault', kind: 'website', match: [{ host: 'repo.ballermc.com' }] },
  ],
};

/** The fixture as the Aggregate Repo and an IPA for every Entry, except one that 404s. */
function network() {
  const files = { [config.aggregateURL]: () => new Response(fixtureText, { status: 200 }) };
  for (const item of JSON.parse(fixtureText).apps) {
    if (item.name === 'UTM') continue;
    files[item.downloadURL] = makeIpa({ bundleID: item.bundleIdentifier, version: item.version, build: item.version, libraries: item.name === 'Spotify' ? ['EeveeSpotify.dylib'] : [], extensions: ['Widget'] });
  }
  return fakeFetch(files);
}

test('the fixture build writes the same Source Files and index.json, byte for byte', async () => {
  const out = temp();
  await runBuild({ config, out, sourcesFile, iconsDir: temp(), fetch: network(), clock: fakeClock(NOW), now: () => new Date(NOW) });
  const site = join(out, 'site');
  const names = ['index.json', ...readdirSync(join(site, 'sources')).sort().map((name) => `sources/${name}`)];
  const serialise = (value) => `${JSON.stringify(value, null, 2)}\n`;
  const published = Object.fromEntries(names.map((name) => {
    const text = readFileSync(join(site, name), 'utf8');
    const value = JSON.parse(text);
    assert.equal(text, serialise(value), `${name} is written as JSON with two spaces`);
    if (name !== 'index.json') for (const field of NOT_COMPARED) delete value[field];
    return [name, value];
  }));

  if (process.env.UPDATE_SNAPSHOT) writeFileSync(SNAPSHOT, serialise(published));
  const expected = JSON.parse(readFileSync(SNAPSHOT, 'utf8'));
  assert.deepEqual(names, Object.keys(expected));
  // As text, so the order of the fields counts too.
  for (const name of names) assert.equal(serialise(published[name]), serialise(expected[name]), name);
});

// Shared Bundle IDs in the run report: the bundle IDs more than one Source File publishes (GLOSSARY.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { validateConfig } from '../src/config.js';
import { runBuild, countSharedBundleIDs } from '../src/pipeline.js';
import { renderReport } from '../src/site.js';
import { fakeFetch, fakeClock, makeIpa } from './helpers/fake-host.js';

const config = validateConfig({
  aggregateURL: 'https://fastsign.dev/repo.json',
  baseURL: 'https://example.github.io/ipa-sources',
  identifierPrefix: 'io.github.example.ipa-sources',
  ipaReads: { maxPerRun: 1000, concurrency: { default: 2 }, delayMs: 0, timeoutMs: 5000, maxTries: 3 },
});
const sourcesFile = { sources: ['a', 'b', 'c'].map((slug) => ({ slug, name: `@${slug}`, kind: 'telegram', match: [{ telegram: slug }] })) };

const entry = (slug, bundleID) => ({ name: `${bundleID} ${slug}`, bundleIdentifier: bundleID, version: '1.0', versionDate: '2026-12-10', iconURL: 'https://source.example/icon.png', downloadURL: `https://fastsign.dev/d/token/${slug}/${bundleID}.ipa`, developerName: 'Dev' });

test('the run report counts the bundle IDs several Source Files publish, and those with several Fingerprints', async () => {
  // [Source, bundle ID, tweak library]
  const builds = [
    ['a', 'com.example.all', 'One.dylib'], ['b', 'com.example.all', 'One.dylib'], ['c', 'com.example.all', 'Two.dylib'],
    ['a', 'com.example.pair', 'One.dylib'], ['b', 'com.example.pair', 'One.dylib'],
    ['a', 'com.example.single', 'One.dylib'],
  ].map(([slug, bundleID, library]) => ({ entry: entry(slug, bundleID), ipa: makeIpa({ bundleID, libraries: [library] }) }));
  const aggregate = JSON.stringify({ apps: builds.map((b) => b.entry) });
  const files = { [config.aggregateURL]: () => new Response(aggregate, { status: 200 }) };
  for (const b of builds) files[b.entry.downloadURL] = b.ipa;
  const out = mkdtempSync(join(tmpdir(), 'shared-'));

  const result = await runBuild({ config, out, sourcesFile, fetch: fakeFetch(files), clock: fakeClock(), now: () => new Date('2026-12-22T03:00:00Z') });

  assert.deepEqual(result.run.sharedBundleIDs, {
    count: 2,
    apps: 5,
    mixed: 1,
    top: [
      { bundleID: 'com.example.all', sources: 3, fingerprints: 2 },
      { bundleID: 'com.example.pair', sources: 2, fingerprints: 1 },
    ],
  });
  const section = /## Shared Bundle IDs\n\n([\s\S]*?)\n\n## /.exec(result.report)?.[1];
  assert.deepEqual(section.split('\n'), [
    '- Shared Bundle IDs: 2, covering 5 apps; 1 carry two or more Fingerprints',
    '- `com.example.all`: 3 Source Files, 2 Fingerprints',
    '- `com.example.pair`: 2 Source Files, 1 Fingerprints',
  ]);
  // Report only.
  for (const name of ['index.json', 'index.html', 'sources/a.json']) assert.ok(!readFileSync(join(out, 'site', name), 'utf8').includes('Shared Bundle'), name);
});

const app = (source, bundleIdentifier, fingerprint = null) => ({ source, bundleIdentifier, fingerprint });

test('an unverified app counts towards a Shared Bundle ID but is no Fingerprint', () => {
  const counted = countSharedBundleIDs([app('a', 'x', null), app('b', 'x', 'one|noext'), app('c', 'x', null)]);
  assert.deepEqual(counted, { count: 1, apps: 3, mixed: 0, top: [{ bundleID: 'x', sources: 3, fingerprints: 1 }] });
});

test('the top 20 are those in the most Source Files, ties sorted by bundle ID', () => {
  const ids = Array.from({ length: 21 }, (_, i) => `com.example.${String(20 - i).padStart(2, '0')}`);
  const apps = ids.flatMap((id) => [app('a', id), app('b', id)]);
  apps.push(app('c', 'com.example.15'));
  const { count, top } = countSharedBundleIDs(apps);
  assert.equal(count, 21);
  assert.equal(top.length, 20);
  assert.deepEqual(top.slice(0, 3).map((row) => row.bundleID), ['com.example.15', 'com.example.00', 'com.example.01']);
  assert.ok(!top.some((row) => row.bundleID === 'com.example.20'), 'the last of the ties is left out');
});

test('a bundle ID cannot break out of its line in the report', () => {
  const report = renderReport({ sources: [], sharedBundleIDs: { count: 1, apps: 2, mixed: 0, top: [{ bundleID: 'a`\n## Injected', sources: 2, fingerprints: 0 }] } });
  assert.ok(report.includes('- `a ## Injected`: 2 Source Files, 0 Fingerprints'));
});

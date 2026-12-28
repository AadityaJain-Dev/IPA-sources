// The passes inside `build` and `seed`: after the IPA reads, within the budget for `build` only, and in the reports.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { validateConfig } from '../../src/config.js';
import { runBuild, runSeed, progressLine } from '../../src/pipeline.js';
import { renderSeedReport } from '../../src/site.js';
import { readPassStore } from '../../src/pass-store.js';
import { tilePNG } from '../../src/icons.js';
import { fakeFetch, fakeClock, makeIpa } from '../helpers/fake-host.js';

const fixtureText = readFileSync(new URL('../fixtures/repo.json', import.meta.url), 'utf8');
const fixture = JSON.parse(fixtureText);
const sourcesFile = JSON.parse(readFileSync(new URL('../../sources.json', import.meta.url), 'utf8'));
const config = validateConfig({
  aggregateURL: 'https://fastsign.dev/repo.json',
  baseURL: 'https://example.github.io/ipa-sources',
  identifierPrefix: 'io.github.example.ipa-sources',
  ipaReads: { maxPerRun: 1000, concurrency: { default: 2 }, delayMs: 0, timeoutMs: 5000, maxTries: 3 },
  passes: { fake: { maxPerRun: 1 } },
});
const temp = () => mkdtempSync(join(tmpdir(), 'pass-pipeline-'));

/** Every Entry's IPA holds two libraries, shared by all of them. */
function network() {
  const files = { [config.aggregateURL]: () => new Response(fixtureText, { status: 200 }) };
  for (const entry of fixture.apps) files[entry.downloadURL] = makeIpa({ bundleID: entry.bundleIdentifier, version: entry.version, build: entry.version, libraries: ['One.dylib', 'Two.dylib'] });
  files['https://github.com/utmapp.png?size=256'] = tilePNG('U', 'avatar');
  return fakeFetch(files);
}

const seen = [];
const pass = {
  name: 'fake',
  store: 'fake.jsonl',
  keys: (builds) => {
    seen.push(builds);
    return builds.flatMap(({ url, facts }) => facts.libraries.map((key) => ({ key, url })));
  },
  read: async () => ({}),
};

test('build runs the passes after the IPA reads, within their budgets, and reports them', async () => {
  const out = temp();
  const fetch = network();
  const options = { config, out, sourcesFile, fetch, clock: fakeClock(), now: () => new Date('2026-12-22T03:00:00Z'), passes: [pass] };
  const first = await runBuild(options);
  const store = join(out, '_state', 'fake.jsonl');
  assert.equal(readPassStore(store).size, 1, 'the budget of 1');
  assert.ok(seen[0].length > 0 && seen[0].every((build) => build.facts.status === 'ok' && build.url), 'every build the IPA reads made ok');
  assert.match(first.report, /fake: read 1 of 1 \(ok 1, failed 0, unreadable 0\); 1 left for later runs \(budget\)/);

  const second = await runBuild(options);
  assert.equal(readPassStore(store).size, 2);
  assert.match(second.report, /fake: read 1 of 1 .*0 left for later runs/);
});

test('seed runs the passes with no budget, and reports them', async () => {
  const stateDir = temp();
  const summary = await runSeed({ config, stateDir, fetch: network(), clock: fakeClock(), passes: [pass] });
  assert.equal(readPassStore(join(stateDir, 'fake.jsonl')).size, 2);
  assert.equal(summary.passes[0].overBudget, 0);
  assert.match(renderSeedReport(summary, { generatedAt: 'now' }), /## Passes[\s\S]*fake: read 2 of 2/);
});

test('an interrupted pass stops the build before it writes the site', async () => {
  const out = temp();
  const stop = new AbortController();
  const stopping = { ...pass, read: async () => { stop.abort(); return {}; } };
  const result = await runBuild({ config, out, sourcesFile, fetch: network(), clock: fakeClock(), stopSignal: stop.signal, passes: [stopping] });
  assert.equal(result.interrupted, true);
  assert.equal(result.inspection.stoppedReason, 'interrupted');
  assert.ok(!existsSync(join(out, 'site', 'index.json')));
});

test('the progress line names the pass', () => {
  const p = { done: 1, total: 2, failed: 0, pausedHosts: [], etaMs: null };
  assert.match(progressLine(p), /^IPA reads 1\/2/);
  assert.match(progressLine({ ...p, label: 'tweakFiles' }), /^tweakFiles 1\/2/);
});

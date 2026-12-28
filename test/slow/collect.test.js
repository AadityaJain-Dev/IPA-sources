// The build and the seed start with Collect (spec "Pipeline").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { validateConfig } from '../../src/config.js';
import { runBuild, runSeed } from '../../src/pipeline.js';
import { fakeFetch, fakeClock, makeIpa } from '../helpers/fake-host.js';

const temp = () => mkdtempSync(join(tmpdir(), 'collect-'));
const config = validateConfig({
  aggregateURL: 'https://fastsign.dev/repo.json',
  baseURL: 'https://example.github.io/ipa-sources',
  identifierPrefix: 'io.github.example.ipa-sources',
  ipaReads: { maxPerRun: 100, concurrency: { default: 2 }, delayMs: 0, timeoutMs: 5000, maxTries: 3 },
});

test('the seed inspects the IPAs of the Entries its Collectors give', async () => {
  const stateDir = temp();
  const url = 'https://example.com/a.ipa';
  const fetch = fakeFetch({ [url]: makeIpa({ bundleID: 'com.example.a', version: '1.0', build: '1' }) });
  let given;
  const fake = {
    id: 'fake',
    collect: async (ctx) => {
      given = ctx;
      return [{ input: 'feed:fake', entries: [{ name: 'A', version: '1.0', downloadURL: url }] }];
    },
  };
  const summary = await runSeed({ config, stateDir, fetch, clock: fakeClock(), collectors: [fake] });
  assert.equal(summary.ok, 1);
  assert.equal(summary.totals.urls, 1);
  assert.ok(!fetch.requests.some((r) => r.url === config.aggregateURL));
  assert.ok(given.hostState instanceof Map);
  assert.equal(given.archive.lines.size, 0);
  assert.equal(existsSync(join(stateDir, 'entry-archive')), false, 'the archive is only read');
});

test('a broken repo.json stops the build and the seed before anything is written', async () => {
  const aggregateFile = join(temp(), 'repo.json');
  writeFileSync(aggregateFile, '{ "apps": [');
  const options = { config, aggregateFile, fetch: fakeFetch({}), clock: fakeClock() };

  const out = temp();
  await assert.rejects(runBuild({ ...options, out, sourcesFile: { sources: [] } }), SyntaxError);
  assert.deepEqual(readdirSync(out, { recursive: true }), ['_state']);

  const stateDir = temp();
  await assert.rejects(runSeed({ ...options, stateDir }), SyntaxError);
  assert.deepEqual(readdirSync(stateDir), []);
});

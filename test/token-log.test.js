import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runTokenCheck, LOG_FILE } from '../src/token-log.js';
import { fakeFetch } from './helpers/fake-host.js';

const URL_ = 'https://fastsign.dev/repo.json';
const sample = (token) => `https://fastsign.dev/d/${token}/handle/App.ipa`;
const repoBody = (token) => () => new Response(`{"apps":[{"url":"${sample(token)}"}]}`, { status: 200 });
const T0 = Date.parse('2026-12-26T10:00:00Z');
const dir = () => mkdtemp(join(tmpdir(), 'token-log-'));
const lines = async (d) => (await readFile(join(d, LOG_FILE), 'utf8')).split('\n').filter(Boolean).map((l) => JSON.parse(l));

test('first run: logs the token with no previous token and makes no old-token request', async () => {
  const d = await dir();
  const fetch = fakeFetch({ [URL_]: repoBody('a') });
  const { summary, changed } = await runTokenCheck({ logDir: d, fetch, url: URL_, now: T0 });
  assert.equal(changed, true);
  assert.match(summary, /^changed: none -> a/);
  assert.equal((await lines(d)).length, 1);
  assert.deepEqual(fetch.requests.map((r) => r.url), [URL_]);
});

test('unchanged token: nothing appended, summary says since when', async () => {
  const d = await dir();
  await runTokenCheck({ logDir: d, fetch: fakeFetch({ [URL_]: repoBody('a') }), url: URL_, now: T0 });
  const { summary, changed } = await runTokenCheck({ logDir: d, fetch: fakeFetch({ [URL_]: repoBody('a') }), url: URL_, now: T0 + 3600_000 });
  assert.equal(changed, false);
  assert.equal(summary, 'unchanged since 2026-12-26');
  assert.equal((await lines(d)).length, 1);
});

test('changed token: checks the old token, appends one entry, reports minutes and status', async () => {
  const d = await dir();
  await runTokenCheck({ logDir: d, fetch: fakeFetch({ [URL_]: repoBody('a') }), url: URL_, now: T0 });
  const fetch = fakeFetch({ [URL_]: repoBody('b'), [sample('a')]: () => new Response('', { status: 404 }) });
  const { summary } = await runTokenCheck({ logDir: d, fetch, url: URL_, now: T0 + 90 * 60000 });
  assert.equal(summary, 'changed: a -> b after 90 min; old token answered 404');
  const all = await lines(d);
  assert.equal(all.length, 2);
  assert.equal(all[1].previousToken, 'a');
  assert.deepEqual(all[1].oldToken, { status: 404, honouredRange: false });
});

test('a failed old-token check is still logged and does not throw', async () => {
  const d = await dir();
  await runTokenCheck({ logDir: d, fetch: fakeFetch({ [URL_]: repoBody('a') }), url: URL_, now: T0 });
  const fetch = fakeFetch({ [URL_]: repoBody('b'), [sample('a')]: () => { throw new Error('boom'); } });
  const { summary } = await runTokenCheck({ logDir: d, fetch, url: URL_, now: T0 + 60000 });
  assert.match(summary, /old token answered no response/);
  assert.equal((await lines(d)).length, 2);
});

test('a corrupt last line is skipped: the last readable entry is the baseline', async () => {
  const d = await dir();
  await runTokenCheck({ logDir: d, fetch: fakeFetch({ [URL_]: repoBody('a') }), url: URL_, now: T0 });
  await writeFile(join(d, LOG_FILE), (await readFile(join(d, LOG_FILE), 'utf8')) + '{"seenAt": broken\n');
  const { changed } = await runTokenCheck({ logDir: d, fetch: fakeFetch({ [URL_]: repoBody('a') }), url: URL_, now: T0 + 1000 });
  assert.equal(changed, false);
});

test('an unreadable current token rejects', async () => {
  const d = await dir();
  const fetch = fakeFetch({ [URL_]: () => new Response('nope', { status: 503 }) });
  await assert.rejects(runTokenCheck({ logDir: d, fetch, url: URL_, now: T0 }), /HTTP 503/);
});

test('appending after a truncated last line (no trailing newline) starts a new line and reads back as the last entry', async () => {
  const d = await dir();
  await writeFile(join(d, LOG_FILE), '{"seenAt":"2026-12-26T09:00:00.000Z","token":"zz');
  await runTokenCheck({ logDir: d, fetch: fakeFetch({ [URL_]: repoBody('a') }), url: URL_, now: T0 });
  const raw = (await readFile(join(d, LOG_FILE), 'utf8')).split('\n');
  assert.equal(raw[0], '{"seenAt":"2026-12-26T09:00:00.000Z","token":"zz');
  const { summary, changed } = await runTokenCheck({ logDir: d, fetch: fakeFetch({ [URL_]: repoBody('a') }), url: URL_, now: T0 + 3600_000 });
  assert.equal(changed, false);
  assert.match(summary, /unchanged/);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readCurrentToken, checkOldToken, nextLogEntry } from '../src/token-probe.js';
import { fakeFetch } from './helpers/fake-host.js';

const URL_ = 'https://fastsign.dev/repo.json';
const sample = (token) => `https://fastsign.dev/d/${token}/handle/App.ipa`;

/** A streamed body of `chunks` that records whether the consumer cancelled it and how much was pulled. */
function streamed(chunks) {
  const state = { cancelled: false, pulled: 0 };
  let i = 0;
  const body = new ReadableStream({
    pull(controller) {
      if (i >= chunks.length) return controller.close();
      state.pulled += chunks[i].length;
      controller.enqueue(Buffer.from(chunks[i++]));
    },
    cancel() { state.cancelled = true; },
  });
  return { state, response: () => new Response(body, { status: 200 }) };
}

test('readCurrentToken finds the first token in the first chunk of a big body and cancels the stream', async () => {
  const head = `{"apps":[{"url":"${sample('tok1')}"},{"url":"${sample('tok1')}"}]}` + ' '.repeat(100);
  const filler = 'x'.repeat(16 * 1024);
  const { state, response } = streamed([head, ...Array(1000).fill(filler)]);
  const fetch = fakeFetch({ [URL_]: response });
  const result = await readCurrentToken({ fetch, url: URL_, userAgent: 'test-agent' });
  assert.deepEqual(result, { token: 'tok1', sampleURL: sample('tok1') });
  assert.equal(state.cancelled, true);
  assert.ok(state.pulled < 64 * 1024);
});

test('readCurrentToken finds a URL split across chunks', async () => {
  const text = `{"u":"${sample('abc')}"}`;
  const { response } = streamed([text.slice(0, 20), text.slice(20)]);
  const result = await readCurrentToken({ fetch: fakeFetch({ [URL_]: response }), url: URL_ });
  assert.equal(result.token, 'abc');
});

test('readCurrentToken rejects when there is no token within 64 KB', async () => {
  const { state, response } = streamed(Array(100).fill('y'.repeat(4096)));
  await assert.rejects(readCurrentToken({ fetch: fakeFetch({ [URL_]: response }), url: URL_ }), /No fastsign\.dev\/d\/<token>/);
  assert.equal(state.cancelled, true);
  assert.ok(state.pulled <= 64 * 1024 + 4096);
});

test('readCurrentToken rejects when the request fails', async () => {
  await assert.rejects(readCurrentToken({ fetch: fakeFetch({}), url: URL_ }), /404/);
  const boom = async () => { throw new Error('offline'); };
  await assert.rejects(readCurrentToken({ fetch: boom, url: URL_ }), /offline/);
});

test('checkOldToken asks for one byte of the same file under the old token and maps the status', async () => {
  const fetch = fakeFetch({ [sample('old')]: Buffer.from('abcdef') });
  assert.deepEqual(await checkOldToken({ fetch, sampleURL: sample('new'), previousToken: 'old' }), { status: 206, honouredRange: true });
  assert.equal(fetch.requests[0].url, sample('old'));
  assert.equal(fetch.requests[0].range, 'bytes=0-0');
  assert.equal(fetch.requests[0].method, 'GET');
});

test('checkOldToken reports 200 (range ignored), 404 and network errors', async () => {
  const fetch = fakeFetch({
    [sample('a')]: () => new Response('whole file', { status: 200 }),
  });
  assert.deepEqual(await checkOldToken({ fetch, sampleURL: sample('new'), previousToken: 'a' }), { status: 200, honouredRange: false });
  assert.deepEqual(await checkOldToken({ fetch, sampleURL: sample('new'), previousToken: 'gone' }), { status: 404, honouredRange: false });
  const boom = async () => { throw new Error('reset'); };
  const result = await checkOldToken({ fetch: boom, sampleURL: sample('new'), previousToken: 'a' });
  assert.equal(result.status, null);
  assert.match(String(result.error), /reset/);
});

test('nextLogEntry is null while the token is unchanged', () => {
  const last = { seenAt: '2026-12-26T00:00:00.000Z', token: 'a' };
  assert.equal(nextLogEntry(last, { token: 'a' }, null, Date.parse('2026-12-26T01:00:00Z')), null);
});

test('nextLogEntry records a change with the interval since the previous token was first seen', () => {
  const last = { seenAt: '2026-12-26T00:00:00.000Z', token: 'a' };
  const entry = nextLogEntry(last, { token: 'b' }, { status: 404, honouredRange: false }, Date.parse('2026-12-26T07:30:00Z'));
  assert.deepEqual(entry, {
    seenAt: '2026-12-26T07:30:00.000Z',
    token: 'b',
    previousToken: 'a',
    previousSeenAt: '2026-12-26T00:00:00.000Z',
    intervalMinutes: 450,
    oldToken: { status: 404, honouredRange: false },
  });
});

test('the first ever entry has no previous token', () => {
  const entry = nextLogEntry(null, { token: 'a' }, null, Date.parse('2026-12-26T00:00:00Z'));
  assert.equal(entry.previousToken, null);
  assert.equal(entry.previousSeenAt, null);
  assert.equal(entry.intervalMinutes, null);
  assert.equal(entry.oldToken, null);
});

/** A fetch that never resolves until its signal aborts. */
const hanging = () => (url, init = {}) => new Promise((_, reject) => {
  init.signal?.addEventListener('abort', () => reject(init.signal.reason));
});

test('readCurrentToken rejects instead of hanging when the request never answers', async () => {
  await assert.rejects(readCurrentToken({ fetch: hanging(), url: URL_, timeoutMs: 20 }));
});

test('checkOldToken returns the failure shape instead of hanging when the request never answers', async () => {
  const result = await checkOldToken({ fetch: hanging(), sampleURL: sample('b'), previousToken: 'a', timeoutMs: 20 });
  assert.equal(result.status, null);
  assert.equal(typeof result.error, 'string');
});

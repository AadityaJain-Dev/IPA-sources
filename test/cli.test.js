import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { main } from '../src/cli.js';

function capture() {
  const lines = [];
  return { lines, out: (line) => lines.push(line), err: (line) => lines.push(line) };
}

test('--help prints usage and exits 0', async () => {
  const io = capture();
  assert.equal(await main(['--help'], io), 0);
  assert.match(io.lines.join('\n'), /Commands:[\s\S]*seed-upload/);
});

test('no command prints usage and exits 1', async () => {
  const io = capture();
  assert.equal(await main([], io), 1);
});

test('an unknown command exits 1 and names it', async () => {
  const io = capture();
  assert.equal(await main(['publish-everything'], io), 1);
  assert.match(io.lines[0], /Unknown command "publish-everything"/);
});

test('the sample Aggregate Repo fixture has the expected shape', async () => {
  const repo = JSON.parse(await readFile(new URL('./fixtures/repo.json', import.meta.url), 'utf8'));
  assert.ok(Array.isArray(repo.apps) && repo.apps.length >= 10);
  assert.equal(repo.news.length, 1);
  for (const entry of repo.apps) assert.equal(entry.versions.length, 1);
});

test('token-check wires the log, the config URL and the injected fetch; exits 0 on a changed token', async () => {
  const { mkdtemp } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = await mkdtemp(join(tmpdir(), 'cli-token-'));
  const calls = [];
  const fetch = async (url, init) => {
    calls.push(url);
    return new Response('{"u":"https://fastsign.dev/d/tok/h/A.ipa"}', { status: 200 });
  };
  const io = capture();
  assert.equal(await main(['token-check', '--log-dir', dir], { ...io, fetch, now: () => Date.parse('2026-12-26T10:00:00Z') }), 0);
  assert.equal(calls[0], 'https://fastsign.dev/repo.json');
  assert.match(io.lines.join('\n'), /changed: none -> tok/);
  const again = capture();
  assert.equal(await main(['token-check', '--log-dir', dir], { ...again, fetch, now: () => Date.parse('2026-12-26T11:00:00Z') }), 0);
  assert.equal(again.lines.join('\n'), 'unchanged since 2026-12-26');
});

test('token-check exits 1 when the current token cannot be read, and needs --log-dir', async () => {
  const fetch = async () => new Response('x', { status: 500 });
  const io = capture();
  assert.equal(await main(['token-check', '--log-dir', '.'], { ...io, fetch }), 1);
  assert.equal(await main(['token-check'], capture()), 1);
});

test('help lists token-check', async () => {
  const io = capture();
  await main(['--help'], io);
  assert.match(io.lines.join('\n'), /token-check/);
});

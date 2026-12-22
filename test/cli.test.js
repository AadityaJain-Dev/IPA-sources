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

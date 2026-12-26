import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const text = await readFile(new URL('../.github/workflows/token-monitor.yml', import.meta.url), 'utf8');
const publish = await readFile(new URL('../.github/workflows/publish.yml', import.meta.url), 'utf8');

test('runs hourly and on demand', () => {
  assert.match(text, /cron: '17 \* \* \* \*'/);
  assert.match(text, /workflow_dispatch:/);
});

test('has its own concurrency group that never cancels a run, separate from publish', () => {
  assert.match(text, /group: token-monitor\b/);
  assert.match(text, /cancel-in-progress: false/);
  assert.doesNotMatch(text, /group: publish\b/);
  assert.match(publish, /group: publish\b/);
});

test('can write contents, installs nothing, and tests nothing', () => {
  assert.match(text, /contents: write/);
  assert.doesNotMatch(text, /npm (ci|install)/);
  assert.match(text, /node-version-file: \.nvmrc/);
});

test('only ever pushes to token-log, never to publish', () => {
  assert.match(text, /refs\/heads\/token-log/);
  assert.doesNotMatch(text, /refs\/heads\/publish/);
  assert.doesNotMatch(text, /origin publish/);
  assert.doesNotMatch(text, /build\b.*--out/);
});

test('runs token-check into ./log, writes the job summary, commits only when the log changed', () => {
  assert.match(text, /node src\/cli\.js token-check --log-dir log/);
  assert.match(text, /GITHUB_STEP_SUMMARY/);
  assert.match(text, /git diff --cached --quiet/);
});

test('the token-check step fails the job when token-check fails, and still writes the summary', () => {
  const step = text.slice(text.indexOf('name: Check the token'), text.indexOf('name: Commit and push'));
  assert.match(step, /set -o pipefail/);
  assert.match(step, /token-check --log-dir log \| tee -a "\$GITHUB_STEP_SUMMARY"/);
});

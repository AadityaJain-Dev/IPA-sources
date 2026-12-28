import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = async (path) => (await readFile(new URL(`../${path}`, import.meta.url), 'utf8')).replace(/\r\n/g, '\n');
const text = await read('.github/workflows/publish.yml');
const gitignore = await read('.gitignore');

/** The workflow's steps in order, each as its own block of text, without comment lines. */
const steps = text.replace(/^ *#.*\n/gm, '').split(/^ {6}- /m).slice(1);
const indexOf = (pattern) => {
  const index = steps.findIndex((step) => pattern.test(step));
  assert.notEqual(index, -1, `no step matches ${pattern}`);
  return index;
};
const stepWith = (pattern) => steps[indexOf(pattern)];

const CHECKOUT = /repository: \$\{\{ secrets\.BACKEND_REPO \}\}/;
const BUILD = /node src\/cli\.js build\b/;
const STATE_PUSH = /node src\/cli\.js state-push\b/;
const PUBLISH_PUSH = /git push origin HEAD:refs\/heads\/publish/;

test('a missing secret stops the run before the Backend checkout', () => {
  const check = indexOf(/BACKEND_TOKEN or BACKEND_REPO missing/);
  assert.match(steps[check], /BACKEND_REPO: \$\{\{ secrets\.BACKEND_REPO \}\}/);
  assert.match(steps[check], /BACKEND_TOKEN: \$\{\{ secrets\.BACKEND_TOKEN \}\}/);
  assert.match(steps[check], /-z "\$BACKEND_REPO"/);
  assert.match(steps[check], /-z "\$BACKEND_TOKEN"/);
  assert.match(steps[check], /exit 1/);
  // With an empty `repository`, actions/checkout would check out this repository instead.
  assert.ok(check < indexOf(CHECKOUT));
});

test('checks the Backend out into ./backend, named only by the secrets', () => {
  const checkout = stepWith(CHECKOUT);
  assert.match(checkout, /uses: actions\/checkout@v7/);
  assert.match(checkout, /token: \$\{\{ secrets\.BACKEND_TOKEN \}\}/);
  assert.match(checkout, /path: backend\n/);
  assert.deepEqual(text.match(/^ *repository:.*$/gm).map((line) => line.trim()), ['repository: ${{ secrets.BACKEND_REPO }}']);
  // The token is not on disk while dependencies install and tests run.
  assert.ok(indexOf(/npm ci/) < indexOf(CHECKOUT));
  assert.ok(indexOf(/npm run test:all/) < indexOf(CHECKOUT));
});

test('a failed Backend checkout stops the run with its own message, before building', () => {
  const id = /\bid: (\S+)/.exec(stepWith(CHECKOUT))[1];
  const explain = indexOf(/BACKEND_TOKEN missing or expired/);
  assert.ok(steps[explain].includes(`if: failure() && steps.${id}.outcome == 'failure'`));
  assert.match(steps[explain], /exit 1/);
  assert.ok(indexOf(CHECKOUT) < explain);
  assert.ok(explain < indexOf(BUILD));
});

test('builds with the state folder in the Backend', () => {
  assert.match(stepWith(BUILD), /--state backend\b/);
});

test('pushes the Backend first, and publishes only if that succeeded', () => {
  const statePush = indexOf(STATE_PUSH);
  const publish = indexOf(PUBLISH_PUSH);
  assert.match(steps[statePush], /state-push --state backend\b/);
  assert.ok(indexOf(BUILD) < statePush);
  assert.ok(statePush < publish);
  // By default a step runs only after every earlier one succeeded; neither of these may change that.
  assert.doesNotMatch(steps[statePush], /^ *if:/m);
  assert.doesNotMatch(steps[publish], /^ *if:/m);
  assert.doesNotMatch(text, /continue-on-error/);
  assert.equal(text.match(new RegExp(PUBLISH_PUSH, 'g')).length, 1);
});

test('removes _state from publish before committing', () => {
  const commit = stepWith(PUBLISH_PUSH);
  const remove = commit.indexOf('git rm -r -q --ignore-unmatch _state\n');
  assert.notEqual(remove, -1);
  assert.ok(remove < commit.indexOf('git add -A'));
  assert.match(commit, /working-directory: publish\n/);
});

test('sets the bot identity for both repositories', () => {
  const statePush = stepWith(STATE_PUSH);
  assert.match(statePush, /git -C backend config user\.name 'github-actions\[bot\]'/);
  assert.match(statePush, /git -C backend config user\.email '41898282\+github-actions\[bot\]@users\.noreply\.github\.com'/);
  const commit = stepWith(PUBLISH_PUSH);
  assert.match(commit, /git config user\.name 'github-actions\[bot\]'/);
  assert.match(commit, /git config user\.email '41898282\+github-actions\[bot\]@users\.noreply\.github\.com'/);
});

test('the artifact holds repo.json and the report, nothing from the Backend', () => {
  assert.equal(text.match(/uses: actions\/upload-artifact/g).length, 1);
  const paths = /path: \|\n((?: {12}\S.*\n)+)/.exec(stepWith(/uses: actions\/upload-artifact/))[1];
  assert.deepEqual(paths.trim().split('\n').map((line) => line.trim()), ['repo.json', 'report.md']);
});

test('the Backend clone is never committed here', () => {
  assert.match(gitignore, /^\/backend\/$/m);
});

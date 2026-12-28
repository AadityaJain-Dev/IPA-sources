// What contributors meet on GitHub: the workflow that tests their pull request and the issue forms. Read as text,
// because there is no YAML parser here; the forms keep one layout so that this stays reliable.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';

const read = async (path) => (await readFile(new URL(`../${path}`, import.meta.url), 'utf8')).replace(/\r\n/g, '\n');
/** Without comment lines, so that a comment can neither satisfy a check nor break one. */
const uncommented = (text) => text.replace(/^ *#.*\n/gm, '');

const workflow = uncommented(await read('.github/workflows/test.yml'));

test('test.yml runs on pull requests, never with the base repository\'s rights', () => {
  assert.match(workflow, /^on:\n(?: {2}.*\n)*? {2}pull_request:/m);
  // pull_request_target runs a stranger's code with a token that can write.
  assert.doesNotMatch(workflow, /pull_request_target/);
});

test('test.yml can only read, and uses no secrets', () => {
  assert.match(workflow, /^permissions:\n {2}contents: read\n/m);
  assert.doesNotMatch(workflow, /\bwrite(-all)?\b/);
  assert.equal(workflow.match(/permissions:/g).length, 1, 'a job may not set its own permissions');
  assert.doesNotMatch(workflow, /secrets\./);
});

test('test.yml installs from the lock file and runs the tests on the .nvmrc version', () => {
  assert.match(workflow, /node-version-file: \.nvmrc\n/);
  assert.match(workflow, /run: npm ci\n/);
  assert.match(workflow, /run: npm run test:all\n/);
});

test('test.yml checks changed feeds without putting anything of the pull request in a shell', () => {
  assert.match(workflow, /npm run --silent source:check -- --changed /);
  // An expression in a script would paste its text into the shell.
  assert.doesNotMatch(workflow, /\$\{\{/);
});

const FOLDER = '.github/ISSUE_TEMPLATE';
const ITEM_TYPES = ['markdown', 'textarea', 'input', 'dropdown', 'checkboxes'];
const files = (await readdir(new URL(`../${FOLDER}/`, import.meta.url))).sort();
const forms = await Promise.all(files.filter((file) => file !== 'config.yml').map(async (file) => ({
  file,
  text: uncommented(await read(`${FOLDER}/${file}`)),
})));

/** The blocks of a form's body, each starting at its "  - " line. */
function items(text) {
  const [, body] = text.split(/^body:\n/m);
  return body.split(/^(?= {2}- )/m).filter((block) => block.trim());
}

const value = (block, pattern) => pattern.exec(block)?.[1];

test('config.yml turns blank issues off', async () => {
  assert.match(uncommented(await read(`${FOLDER}/config.yml`)), /^blank_issues_enabled: false$/m);
});

test('there is a form for everything a contributor can ask for, each under its own name', () => {
  for (const file of ['add-a-feed', 'bug-report', 'feature-request', 'fix-a-source', 'remove-my-source', 'wanted-source']) {
    assert.ok(files.includes(`${file}.yml`), `no ${file}.yml`);
  }
  const names = forms.map((form) => value(form.text, /^name: (.+)$/m));
  assert.equal(new Set(names).size, names.length, names.join(', '));
});

for (const { file, text } of forms) {
  test(`${file} is an issue form GitHub accepts`, () => {
    for (const key of ['name', 'description']) assert.match(text, new RegExp(`^${key}: \\S`, 'm'), `no ${key}:`);
    assert.match(text, /^body:$/m, 'no body:');

    const blocks = items(text);
    assert.ok(blocks.length > 0, 'an empty body');
    // Every "- type:" must open an item, or the check below would not see it.
    assert.equal(text.match(/^ *- type:/gm).length, blocks.length);

    const ids = [];
    const labels = [];
    for (const block of blocks) {
      const type = value(block, /^ {2}- type: (\S+)\n/);
      assert.ok(ITEM_TYPES.includes(type), `an item of type ${type}:\n${block}`);
      if (type === 'markdown') {
        assert.match(block, /^ {4}attributes:\n {6}value: /m, `markdown without a value:\n${block}`);
        continue;
      }
      const id = value(block, /^ {4}id: ([A-Za-z0-9_-]+)$/m);
      assert.ok(id, `no id:\n${block}`);
      const label = value(block, /^ {4}attributes:\n(?: {6,}.*\n|\n)*? {6}label: (.+)$/m);
      assert.ok(label, `no label:\n${block}`);
      ids.push(id);
      labels.push(label);
      if (type === 'dropdown' || type === 'checkboxes') assert.match(block, /^ {6}options:\n {8}- /m, `no options:\n${block}`);
    }
    assert.equal(new Set(ids).size, ids.length, `an id used twice: ${ids.join(', ')}`);
    assert.equal(new Set(labels).size, labels.length, `a label used twice: ${labels.join(', ')}`);
  });
}

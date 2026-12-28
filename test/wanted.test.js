// The Wanted Lists in wanted/: what has no feed yet (spec "Wanted Lists"). Anyone adds to them by pull request, so a
// refusal names the file and the entry. Only their format is checked: nothing here is ever fetched.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';

/** Each list's file, the shape of one entry, and what to tell someone whose entry has another shape. */
const LISTS = {
  github: {
    file: 'wanted/github.json',
    entry: /^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/(?!\.{1,2}$)[A-Za-z0-9._-]{1,100}$/,
    shape: 'write it "owner/repo", not as a link',
  },
  telegram: {
    file: 'wanted/telegram.json',
    entry: /^[A-Za-z][A-Za-z0-9_]{4,31}$/,
    shape: 'write the channel handle alone (5 to 32 letters, digits or "_", starting with a letter): no "@" and no link',
  },
  websites: {
    file: 'wanted/websites.json',
    // A host of two or more labels joined by "(dot)", then an optional path whose dots are written the same way.
    // No ".", ":" or "@" can pass, so neither a browser nor a Markdown renderer makes a link of an entry.
    entry: /^(?:[A-Za-z0-9-]+\(dot\))+[A-Za-z]{2,}(?:\/(?:[A-Za-z0-9_~-]|%[0-9A-Fa-f]{2}|\(dot\))+)*$/,
    shape: 'write the host, then an optional path, with every "." as "(dot)": no scheme, port, query or final "/"',
  },
};

/** What is wrong with a list's text, one line per problem; an empty array when nothing is. */
function problems({ file, entry, shape }, source) {
  const text = source.replace(/\r\n/g, '\n');
  let list;
  try {
    list = JSON.parse(text);
  } catch (error) {
    return [`${file} is not valid JSON: ${error.message}`];
  }
  if (!Array.isArray(list) || list.some((value) => typeof value !== 'string')) return [`${file} must be an array of strings`];

  const found = [];
  const seen = new Map();
  for (const value of list) {
    const named = `${file}: ${JSON.stringify(value)}`;
    if (!entry.test(value)) found.push(`${named} is not an entry: ${shape}`);
    const lower = value.toLowerCase();
    if (seen.has(lower)) found.push(`${named} is listed already, as ${JSON.stringify(seen.get(lower))}`);
    else seen.set(lower, value);
  }
  const sorted = [...list].sort();
  const at = list.findIndex((value, index) => value !== sorted[index]);
  if (at >= 0) found.push(`${file}: ${JSON.stringify(sorted[at])} is out of order: it belongs before ${JSON.stringify(list[at])}`);
  if (!found.length && text !== `${JSON.stringify(list, null, 2)}\n`) {
    found.push(`${file} is not laid out as a list: one entry a line, indented 2 spaces, with a final newline`);
  }
  return found;
}

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const fixture = (...entries) => `${JSON.stringify(entries, null, 2)}\n`;

for (const list of Object.values(LISTS)) {
  test(`${list.file} holds well-formed entries, sorted and listed once`, async () => {
    assert.deepEqual(problems(list, await read(list.file)), []);
  });
}

test('wanted/ holds only the three lists and their notes', async () => {
  const names = await readdir(new URL('../wanted/', import.meta.url));
  assert.deepEqual(names.sort().map((name) => `wanted/${name}`), [...Object.values(LISTS).map((list) => list.file), 'wanted/findings.md'].sort());
});

for (const [name, entries] of [
  ['github', ['a/b', 'G-Ray/pikatorrent', 'owner/repo.github.io', 'x/.github']],
  ['telegram', ['MelonsIPAs', 'a1234', `a${'_'.repeat(31)}`]],
  ['websites', ['a(dot)io', 'archive(dot)org/details/iOSObscura', 'www(dot)example(dot)com/a%20b/file(dot)html']],
]) {
  test(`the ${name} list takes each of its shapes`, () => {
    assert.deepEqual(problems(LISTS[name], fixture(...[...entries].sort())), []);
  });
}

for (const [name, bad] of [
  ['github', 'owner'],
  ['github', 'owner/'],
  ['github', 'owner/repo/releases'],
  ['github', 'owner/..'],
  ['github', 'https://github.com/owner/repo'],
  ['github', 'github.com/owner'],
  ['telegram', '@channel'],
  ['telegram', 't.me/channel'],
  ['telegram', 'https://t.me/channel'],
  ['telegram', 'abcd'],
  ['telegram', '1channel'],
  ['telegram', `a${'b'.repeat(32)}`],
  ['websites', 'example.com'],
  ['websites', 'www(dot)example.com'],
  ['websites', 'example(dot)com/index.html'],
  ['websites', 'https://example(dot)com'],
  ['websites', '//example(dot)com'],
  ['websites', 'user@example(dot)com'],
  ['websites', 'mailto:user(dot)example(dot)com'],
  ['websites', 'localhost'],
  ['websites', 'example(dot)com/'],
  ['websites', 'example(dot)com/a b'],
  ['websites', 'example[.]com'],
]) {
  test(`the ${name} list refuses ${JSON.stringify(bad)}, naming the file and the entry`, () => {
    const found = problems(LISTS[name], fixture(bad));
    assert.equal(found.length, 1, found.join('\n'));
    assert.ok(found[0].startsWith(`${LISTS[name].file}: ${JSON.stringify(bad)} is not an entry`), found[0]);
  });
}

for (const [label, entries, expected] of [
  ['the same entry twice', ['a/b', 'a/b'], 'wanted/github.json: "a/b" is listed already, as "a/b"'],
  ['entries that differ only in case', ['A/B', 'a/b'], 'wanted/github.json: "a/b" is listed already, as "A/B"'],
  // Plain character order, as Array.prototype.sort() has it: every capital comes before every small letter.
  ['entries out of order', ['a/b', 'C/d'], 'wanted/github.json: "C/d" is out of order: it belongs before "a/b"'],
]) {
  test(`a list refuses ${label}`, () => {
    assert.deepEqual(problems(LISTS.github, fixture(...entries)), [expected]);
  });
}

for (const [label, text, reason] of [
  ['broken JSON', '[\n  "a/b",\n]\n', /is not valid JSON/],
  ['an object', '{}\n', /must be an array of strings/],
  ['a value that is not a string', '[\n  1\n]\n', /must be an array of strings/],
  ['another indent', '[\n    "a/b"\n]\n', /laid out/],
  ['one line', '["a/b"]\n', /laid out/],
  ['no final newline', '[\n  "a/b"\n]', /laid out/],
]) {
  test(`a list refuses ${label}, naming the file`, () => {
    const found = problems(LISTS.github, text);
    assert.equal(found.length, 1);
    assert.ok(found[0].startsWith('wanted/github.json '), found[0]);
    assert.match(found[0], reason);
  });
}

test('a list may be checked out with CRLF line ends', () => {
  assert.deepEqual(problems(LISTS.github, '[\r\n  "a/b"\r\n]\r\n'), []);
});

test('every Telegram channel the Aggregate Repo proxies is on the Telegram Wanted List', async () => {
  const { sources } = JSON.parse(await read('sources.json'));
  const proxied = sources.filter((source) => source.match.some((rule) => rule.telegram));
  assert.equal(proxied.length, 14);
  const listed = new Set(JSON.parse(await read(LISTS.telegram.file)).map((handle) => handle.toLowerCase()));
  // A match rule names the folder in fastsign's links, which is not always the handle ("ipa-dark" is t.me/ipa_dark),
  // so the handle is the one the Source's website links to.
  for (const { slug, website } of proxied) {
    const [, handle] = website.match(/^https:\/\/t\.me\/(\w+)$/) ?? [];
    assert.ok(handle && listed.has(handle.toLowerCase()), `${slug}: ${website} is not in ${LISTS.telegram.file}`);
  }
});

test('no code under src/ reads wanted/', async () => {
  const src = new URL('../src/', import.meta.url);
  const files = (await readdir(src, { recursive: true, withFileTypes: true })).filter((file) => file.isFile());
  assert.ok(files.length > 20, 'src/ was not read');
  // The folder or a list's file name, in a path or a string; "wanted" as a variable name is fine.
  const reads = /wanted[/\\]|(['"`])wanted\1|\b(github|telegram|websites)\.json\b/;
  for (const file of files) {
    const path = `${file.parentPath}/${file.name}`;
    assert.doesNotMatch(await readFile(path, 'utf8'), reads, path);
  }
});

// `seed --part i/n`: a seed split over several computers, each reading its own part (spec "Local seed run"). The
// Backend is a local bare repository, and each "computer" is a project folder with its own clone of it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { main } from '../../src/cli.js';
import { parsePart, partOf, inPart } from '../../src/seed-part.js';
import { factsKey, FactsMap, readFacts, writeFactsFolder, FACTS_DIR, FACTS_VERSION } from '../../src/facts-store.js';
import { selectWork } from '../../src/inspector.js';
import { runPasses } from '../../src/passes.js';
import { readPassStore, writePassStore } from '../../src/pass-store.js';
import { validateConfig } from '../../src/config.js';
import { progressLine, PASSES } from '../../src/pipeline.js';
import { extensionTypesPass } from '../../src/extension-pass.js';
import { fakeFetch, fakeClock } from '../helpers/fake-host.js';
import { buildZip } from '../helpers/zip-builder.js';
import { encodeBplist } from '../helpers/bplist-builder.js';
import { standardPNG } from '../helpers/png-builder.js';

const AGGREGATE_URL = 'https://fastsign.dev/repo.json';
const identity = { GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.invalid', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.invalid' };
const git = (args, cwd) => execFileSync('git', ['-c', 'core.autocrlf=false', ...args], { cwd, env: { ...process.env, ...identity }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const temp = (prefix) => mkdtempSync(join(tmpdir(), prefix));
const parts = (count) => Array.from({ length: count }, (_, i) => ({ index: i + 1, count }));
const ok = (url, at, extra = {}) => ({ url, status: 'ok', checkedAt: at, ...extra });

const ipaURL = (n) => `https://github.com/owner/repo/releases/download/v1/App${n}.ipa`;
const NUMBERS = Array.from({ length: 12 }, (_, i) => i + 1);
const URLS = NUMBERS.map(ipaURL);

/**
 * An IPA with something for every pass: a tweak library of its own and one all share, a Settings Bundle, an extension
 * and an icon.
 */
function ipa(n) {
  const app = 'Payload/App.app/';
  return buildZip([
    { name: `${app}Info.plist`, data: encodeBplist({ CFBundleIdentifier: `com.example.app${n}`, CFBundleShortVersionString: '1.0', CFBundleVersion: '1', CFBundleExecutable: 'App', CFBundleIconFiles: ['AppIcon60x60'] }) },
    { name: `${app}App`, data: 'binary' },
    { name: `${app}Frameworks/Shared.dylib`, data: 'the library every build has', method: 0 },
    { name: `${app}Frameworks/Tweak${n}.dylib`, data: `the tweak of build ${n}`, method: 0 },
    { name: `${app}Tweak${n}.bundle/Root.plist`, data: encodeBplist({ items: [{ cell: 'PSSwitchCell', label: `Setting of build ${n}` }] }) },
    { name: `${app}PlugIns/Share.appex/Info.plist`, data: encodeBplist({ NSExtension: { NSExtensionPointIdentifier: 'com.apple.share-services' } }) },
    { name: `${app}AppIcon60x60@2x.png`, data: standardPNG([[n, 2, 3, 255]]), method: 0 },
  ]);
}

/** The Aggregate Repo and the IPAs it lists, as one fake host. */
function network() {
  const apps = NUMBERS.map((n) => ({ name: `App ${n}`, bundleIdentifier: `com.example.app${n}`, developerName: 'owner', downloadURL: ipaURL(n), version: '1.0' }));
  return fakeFetch({
    [AGGREGATE_URL]: () => new Response(JSON.stringify({ apps }), { status: 200 }),
    ...Object.fromEntries(NUMBERS.map((n) => [ipaURL(n), ipa(n)])),
  });
}

/** A local bare repository standing in for a Backend that was filled already. */
function createBackend() {
  const root = temp('part-backend-');
  const remote = join(root, 'remote.git').replaceAll('\\', '/');
  git(['init', '-q', '--bare', '-b', 'main', remote], root);
  const writer = join(temp('part-writer-'), 'clone');
  git(['clone', '-q', remote, writer], root);
  git(['checkout', '-q', '-B', 'main'], writer);
  writeFileSync(join(writer, 'variants.json'), `${JSON.stringify({ version: 1, libraries: [], sources: {} })}\n`);
  git(['add', '-A'], writer);
  git(['commit', '-q', '-m', 'start'], writer);
  git(['push', '-q', 'origin', 'main'], writer);
  const checkout = () => {
    const dir = join(temp('part-reader-'), 'clone');
    git(['clone', '-q', remote, dir], root);
    return dir;
  };
  return { remote, checkout };
}

/** A computer: a project folder with its own .cache/ and, once a command ran, its own clone of the Backend. */
function computer(backend, fetch = network()) {
  const root = temp('part-computer-');
  const stateDir = join(root, '.cache', '_state');
  return {
    root,
    stateDir,
    fetch,
    async run(argv, env = {}) {
      const printed = [];
      const code = await main(argv, {
        out: (line) => printed.push(line), err: (line) => printed.push(line),
        root, backendURL: () => backend.remote, fetch, clock: fakeClock(),
        env: { ...identity, BACKEND_REPO: 'owner/backend', ...env },
      });
      return { code, text: printed.join('\n') };
    },
    /** The IPA URLs it asked for. */
    asked: () => [...new Set(fetch.requests.map((r) => r.url).filter((url) => url !== AGGREGATE_URL))].sort(),
    report: () => readFileSync(join(root, '.cache', 'seed-report.md'), 'utf8'),
  };
}

/** Without the times of the reads, which differ from run to run. */
const untimed = (records) => Object.fromEntries([...records].sort(([a], [b]) => a.localeCompare(b)).map(([key, { checkedAt, lastTriedAt, ...rest }]) => [key, rest]));

/** Every store the seed writes, as a folder holds them. */
function stores(dir) {
  const icons = join(dir, 'app-icons');
  return {
    facts: untimed(readFacts(join(dir, FACTS_DIR))),
    ...Object.fromEntries(PASSES.map((pass) => [pass.store, untimed(readPassStore(join(dir, pass.store)))])),
    icons: existsSync(icons) ? Object.fromEntries(readdirSync(icons).sort().map((name) => [name, readFileSync(join(icons, name)).toString('base64')])) : {},
  };
}

/** How many keys the passes' stores hold in all. */
const passKeys = (dir) => PASSES.reduce((sum, pass) => sum + readPassStore(join(dir, pass.store)).size, 0);

const partKeys = [
  ...Array.from({ length: 300 }, (_, i) => `https://files.example.com/${i}.ipa`),
  ...Array.from({ length: 300 }, (_, i) => `https://fastsign.dev/d/token/handle/${i}.ipa`),
  ...Array.from({ length: 300 }, (_, i) => `${1_000_000 + i}:${i}`),
  ...Array.from({ length: 300 }, (_, i) => `com.example.app${i}`),
  ...Array.from({ length: 300 }, (_, i) => `com.example.app${i}/Share`),
];

test('the parts never overlap and together hold every IPA and every pass key', () => {
  for (const count of [2, 3, 16]) {
    const sizes = new Array(count).fill(0);
    for (const key of partKeys) {
      const own = parts(count).filter((part) => inPart(key, part));
      assert.equal(own.length, 1, `${key} of ${count}`);
      assert.equal(own[0].index, partOf(key, count));
      sizes[own[0].index - 1] += 1;
    }
    assert.ok(sizes.every((size) => size > 0.5 * (partKeys.length / count)), `uneven parts: ${sizes}`);
  }
  assert.ok(partKeys.every((key) => inPart(key, null)), 'no --part takes everything');
});

test('the part comes from the Facts key, so a new fastsign.dev token does not move an IPA', () => {
  const tokens = Array.from({ length: 20 }, (_, i) => `https://fastsign.dev/d/token${i}/handle/App.ipa`);
  assert.equal(new Set(tokens.map((url) => partOf(url, 16))).size, 1);
  assert.equal(partOf(factsKey(tokens[0]), 16), partOf(tokens[0], 16));
});

test('--part is i/n, with n from 2 to 16 and i from 1 to n', () => {
  assert.deepEqual(parsePart('1/2'), { index: 1, count: 2 });
  assert.deepEqual(parsePart('16/16'), { index: 16, count: 16 });
  for (const value of ['', '1', '0/2', '3/2', '1/1', '1/17', '2/0', '-1/2', '1/2/3', 'a/b', '01/2', '1/02', ' 1/2', '1/2 ', '1.5/2', '1,2']) {
    assert.throws(() => parsePart(value), /--part must be i\/n/, JSON.stringify(value));
  }
});

test('a wrong --part stops seed and seed-upload before any network or git call', async () => {
  const backend = createBackend();
  for (const command of ['seed', 'seed-upload']) {
    for (const value of ['0/2', '3/2', '1/1', '1/17', 'two', '']) {
      const place = computer(backend);
      const trace = join(place.root, 'git-trace.log');
      const { code, text } = await place.run([command, `--part=${value}`], { GIT_TRACE: trace });
      assert.equal(code, 1, `${command} ${value}`);
      assert.match(text, /--part must be i\/n, such as 1\/2/, `${command} ${value}`);
      assert.equal(place.fetch.requests.length, 0);
      assert.equal(existsSync(trace), false, `${command} ran git`);
      assert.equal(existsSync(join(place.root, '.cache')), false);
    }
    const { code, text } = await computer(backend).run([command, '--part']);
    assert.equal(code, 1);
    assert.match(text, /--part/);
  }
});

test('a --part that npm kept for itself stops the command, instead of seeding every IPA', async () => {
  // Without the "--": `npm run seed --part=1/2` passes nothing on, `npm run seed --part 1/2` only the "1/2".
  for (const command of ['seed', 'seed-upload']) {
    for (const [args, value] of [[[], '1/2'], [['1/2'], 'true']]) {
      const place = computer(createBackend());
      const { code, text } = await place.run([command, ...args], { npm_config_part: value });
      assert.equal(code, 1, command);
      assert.match(text, /npm kept --part for itself.*node src\/cli\.js/s);
      assert.equal(place.fetch.requests.length, 0);
    }
  }
});

test('other commands take no --part', async () => {
  for (const command of ['build', 'seed-download']) {
    const { code, text } = await computer(createBackend()).run([command, '--part', '1/2']);
    assert.equal(code, 1, command);
    assert.match(text, /Unknown option '--part'/);
  }
});

test('inside a part, the work and its order are those of a full seed', () => {
  const now = Date.parse('2026-12-22T00:00:00Z');
  const past = '2026-12-01T00:00:00Z';
  const later = '2027-01-01T00:00:00Z';
  const url = (n) => `https://files.example.com/${n}.ipa`;
  const record = [
    null,
    { status: 'failed', nextTryAt: past },
    { status: 'failed', nextTryAt: later },
    { status: 'ok', factsVersion: FACTS_VERSION - 1 },
    { status: 'ok', factsVersion: FACTS_VERSION },
    { status: 'unreadable', nextTryAt: past },
    { status: 'unreadable', nextTryAt: later },
  ];
  const urls = Array.from({ length: 140 }, (_, i) => url(i));
  const facts = new FactsMap(urls.map((u, i) => [u, record[i % record.length]]).filter(([, r]) => r).map(([u, r]) => [u, { url: u, ...r }]));
  const select = (part) => selectWork(urls, facts, { now, upgrade: true, part });
  const whole = select(undefined);
  for (const count of [2, 3, 16]) {
    const each = parts(count).map(select);
    for (const [index, selection] of each.entries()) {
      assert.deepEqual(selection.work, whole.work.filter((u) => partOf(u, count) === index + 1));
      assert.equal(selection.urlCount, urls.filter((u) => partOf(u, count) === index + 1).length);
    }
    for (const name of ['neverTried', 'dueRetries', 'waitingRetries', 'upgrades', 'dueRechecks', 'waitingRechecks']) {
      assert.equal(each.reduce((sum, selection) => sum + selection[name], 0), whole[name], name);
    }
  }
});

test('each part of a pass reads its own keys, and together every key once', async () => {
  const config = validateConfig({
    aggregateURL: AGGREGATE_URL, baseURL: 'https://example.github.io/x', identifierPrefix: 'io.github.example.x',
    ipaReads: { concurrency: { default: 2 }, delayMs: 0, timeoutMs: 1000, maxTries: 3 }, passes: { fake: { maxPerRun: 1000 } },
  });
  const url = 'https://files.example.com/one.ipa';
  const keys = partKeys.slice(600, 700);
  const pass = { name: 'fake', store: 'fake.jsonl', keys: () => keys.map((key) => ({ key, url })), read: async () => ({}) };
  const readIpa = { open: async () => ({ entries: [{ name: 'Payload/App.app/Info.plist' }] }) };
  for (const count of [2, 3, 16]) {
    const read = [];
    for (const part of parts(count)) {
      const stateDir = temp('part-pass-');
      const { passes } = await runPasses([pass], { builds: [], stateDir, config, readIpa, part, clock: fakeClock() });
      const own = [...readPassStore(join(stateDir, 'fake.jsonl')).keys()];
      assert.ok(own.every((key) => partOf(key, count) === part.index));
      assert.equal(passes[0].keys, own.length, 'the counts cover the part');
      read.push(...own);
    }
    assert.deepEqual(read.sort(), [...keys].sort());
  }
});

test('seed --part 1/2 reads only its IPAs and its pass keys, and says which part ran', async () => {
  const backend = createBackend();
  const place = computer(backend);
  const own = URLS.filter((url) => partOf(url, 2) === 1).sort();
  assert.ok(own.length > 0 && own.length < URLS.length, 'the fixture has IPAs in both parts');

  const { code, text } = await place.run(['seed', '--part', '1/2']);
  assert.equal(code, 0, text);
  assert.deepEqual(place.asked(), own);
  assert.deepEqual([...readFacts(join(place.stateDir, FACTS_DIR)).values()].map((r) => r.url).sort(), own);
  for (const pass of PASSES) {
    const keys = [...readPassStore(join(place.stateDir, pass.store)).keys()];
    assert.ok(keys.every((key) => partOf(key, 2) === 1), `${pass.name} read a key of part 2`);
  }
  assert.ok(passKeys(place.stateDir) > 0, 'some pass keys are in part 1');

  assert.match(text, new RegExp(`IPA reads \\(part 1 of 2\\) ${own.length}/${own.length}`));
  assert.match(text, /tweakFiles \(part 1 of 2\)/);
  assert.match(text, new RegExp(`Read ${own.length} IPAs this run \\(part 1 of 2\\)`));
  assert.match(text, new RegExp(`IPAs of part 1 of 2: ${own.length} ok`));
  assert.match(text, /npm run seed:upload -- --part 1\/2/);
  assert.match(place.report(), /part 1 of 2/);
  assert.match(place.report(), new RegExp(`URLs in part 1 of 2: ${own.length}\\b`));
});

test('a seed without --part reads every IPA and every key, and says nothing about parts', async () => {
  const place = computer(createBackend());
  const { code, text } = await place.run(['seed']);
  assert.equal(code, 0, text);
  assert.deepEqual(place.asked(), [...URLS].sort());
  assert.equal(passKeys(place.stateDir), 13 + 12 + 12 + 12, 'tweak files, settings bundles, extensions, icons');
  assert.doesNotMatch(text, /part \d/);
  assert.doesNotMatch(place.report(), /part \d/);
  assert.match(place.report(), /URLs in the Aggregate Repo: 12\b/);
  assert.match(text, /All IPAs: 12 ok/);
  assert.match(text, /run "npm run seed:upload"\./);
  assert.equal(progressLine({ done: 1, total: 2, failed: 0, pausedHosts: [], etaMs: null }), 'IPA reads 1/2 · failed 0 · about … left');
});

/** Runs the README's commands on the two computers in the order `steps` gives. */
async function split(computers, steps) {
  const seeds = [];
  for (const [command, index] of steps) {
    const { code, text } = await computers[index].run([command, '--part', `${index}/2`]);
    assert.equal(code, 0, `${command} ${index}: ${text}`);
    if (command === 'seed') seeds.push({ index, text });
  }
  return seeds;
}

const FIRST_ROUND = {
  'one after the other': [['seed', 1], ['seed-upload', 1], ['seed', 2], ['seed-upload', 2]],
  'at the same time': [['seed', 1], ['seed', 2], ['seed-upload', 2], ['seed-upload', 1]],
};
const SECOND_ROUND = [['seed', 1], ['seed-upload', 1], ['seed', 2], ['seed-upload', 2]];

for (const [name, firstRound] of Object.entries(FIRST_ROUND)) {
  test(`two parts run ${name}, then again, end with the facts and pass stores of a single seed`, async () => {
    const single = createBackend();
    const one = computer(single);
    for (const command of ['seed', 'seed-upload']) assert.equal((await one.run([command])).code, 0);
    const expected = stores(single.checkout());
    assert.equal(Object.keys(expected.facts).length, 12);
    assert.equal(Object.keys(expected.icons).length, 12);

    const backend = createBackend();
    const computers = { 1: computer(backend), 2: computer(backend) };
    await split(computers, firstRound);
    const halfway = stores(backend.checkout());
    assert.deepEqual(halfway.facts, expected.facts, 'one round reads every IPA');
    assert.notDeepEqual(halfway, expected, 'the fixture needs the second round for some pass keys');

    for (const { index, text } of await split(computers, SECOND_ROUND)) {
      assert.match(text, /Merged 12 IPA records from the Backend/);
      assert.match(text, new RegExp(`Read 0 IPAs this run \\(part ${index} of 2\\)`), 'no IPA is left in its part');
    }
    assert.deepEqual(stores(backend.checkout()), expected);
  });
}

test('seed-upload --part counts only its own part as never attempted', async () => {
  const backend = createBackend();
  const place = computer(backend);
  const own = URLS.filter((url) => partOf(url, 2) === 1);
  const others = URLS.length - own.length;
  writeFactsFolder(join(place.stateDir, FACTS_DIR), new FactsMap(own.map((url) => [url, ok(url, '2026-12-22')])));
  writeFileSync(join(place.root, '.cache', 'repo.json'), JSON.stringify({ apps: URLS.map((url) => ({ downloadURL: url })) }));

  const whole = await place.run(['seed-upload']);
  assert.equal(whole.code, 1);
  assert.match(whole.text, new RegExp(`${others} IPAs were never attempted.*--part.*--force`, 's'));
  const other = await place.run(['seed-upload', '--part', '2/2']);
  assert.equal(other.code, 1);
  assert.match(other.text, new RegExp(`${others} IPAs of part 2 of 2 were never attempted.*npm run seed -- --part 2/2.*--force`, 's'));
  const uploaded = await place.run(['seed-upload', '--part', '1/2']);
  assert.equal(uploaded.code, 0, uploaded.text);
  assert.match(uploaded.text, new RegExp(`the Backend now holds ${own.length} IPA records`));

  writeFactsFolder(join(place.stateDir, FACTS_DIR), new FactsMap());
  writeFactsFolder(join(place.stateDir, FACTS_DIR), new FactsMap([[own[0], ok(own[0], '2026-12-22')]]));
  const short = await place.run(['seed-upload', '--part', '1/2']);
  assert.equal(short.code, 1);
  assert.match(short.text, new RegExp(`${own.length - 1} IPAs of part 1 of 2 were never attempted`));
  assert.equal((await place.run(['seed-upload', '--part', '1/2', '--force'])).code, 0);
});

/** A computer that finished part `index`, with records in the same facts files and pass stores as the other's. */
function finished(backend, index) {
  const place = computer(backend);
  const own = URLS.filter((url) => partOf(url, 2) === index);
  writeFactsFolder(join(place.stateDir, FACTS_DIR), new FactsMap(own.map((url) => [url, ok(url, '2026-12-22')])));
  writePassStore(join(place.stateDir, extensionTypesPass.store), new Map([[`com.example.part${index}/Share`, { key: `com.example.part${index}/Share`, status: 'ok', checkedAt: '2026-12-22' }]]));
  writePassStore(join(place.stateDir, 'tweak-files.jsonl'), new Map([[`${index}:1`, { key: `${index}:1`, status: 'ok', checkedAt: '2026-12-22' }]]));
  writeFileSync(join(place.root, '.cache', 'repo.json'), JSON.stringify({ apps: URLS.map((url) => ({ downloadURL: url })) }));
  return { place, own };
}

test('two uploads at the same moment both land: the one that loses the push merges and pushes again', async () => {
  const backend = createBackend();
  const first = finished(backend, 1);
  const second = finished(backend, 2);
  // Both computers have their own clone before either uploads.
  for (const { place } of [first, second]) assert.equal((await place.run(['seed-download'])).code, 0);
  // The second computer uploads to a copy of the Backend; its commit is then pushed to the real one in the moment
  // between the first computer's pull and its push.
  const copy = join(temp('part-copy-'), 'copy.git').replaceAll('\\', '/');
  cpSync(backend.remote, copy, { recursive: true });
  const early = computer({ remote: copy });
  cpSync(join(second.place.root, '.cache'), join(early.root, '.cache'), { recursive: true, filter: (path) => !path.includes(`${join('.cache', 'backend')}`) });
  assert.equal((await early.run(['seed-upload', '--part', '2/2'])).code, 0);

  const marker = join(first.place.root, 'raced').replaceAll('\\', '/');
  const hook = join(first.place.root, '.cache', 'backend', '.git', 'hooks', 'pre-push');
  mkdirSync(dirname(hook), { recursive: true });
  writeFileSync(hook, `#!/bin/sh\n[ -e "${marker}" ] && exit 0\n: > "${marker}"\nenv -u GIT_DIR git --git-dir="${copy}" push -q "${backend.remote}" main:main\n`);
  chmodSync(hook, 0o755);

  const lost = await first.place.run(['seed-upload', '--part', '1/2']);
  assert.equal(lost.code, 0, lost.text);
  assert.ok(existsSync(marker), 'the other upload ran during this one');
  assert.match(lost.text, /The push failed; fetching and merging \(retry 1 of 3\)/);

  const dir = backend.checkout();
  assert.deepEqual([...readFacts(join(dir, FACTS_DIR)).values()].map((r) => r.url).sort(), [...URLS].sort());
  assert.deepEqual([...readPassStore(join(dir, extensionTypesPass.store)).keys()].sort(), ['com.example.part1/Share', 'com.example.part2/Share']);
  assert.deepEqual([...readPassStore(join(dir, 'tweak-files.jsonl')).keys()].sort(), ['1:1', '2:1']);
  assert.equal(git(['rev-list', '--count', 'HEAD'], dir), '3', 'neither upload replaced the other');
});

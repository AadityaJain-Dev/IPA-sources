// The start of the main program (ipa-reread 10): the record's `main`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { createIpaReader, HostTroubleError, MAIN_PROGRAM_CAP } from '../src/ipa-reader.js';
import { openFactsStore, readFacts, STATUS } from '../src/facts-store.js';
import { inspect } from '../src/inspector.js';
import { loadConfig } from '../src/config.js';
import { fakeClock, fakeFetch } from './helpers/fake-host.js';
import { buildZip } from './helpers/zip-builder.js';
import { encodeBplist } from './helpers/bplist-builder.js';
import { buildFat, buildMachO, buildVersion, CPU, dylib, encryption } from './helpers/macho-builder.js';

const URL_A = 'https://github.com/o/r/releases/download/v1/App.ipa';
const PROGRAM = 'Payload/App.app/App';

const COMMANDS = [
  dylib('@executable_path/YTLite.dylib'),
  dylib('/usr/lib/libobjc.A.dylib'),
  dylib('/System/Library/Frameworks/UIKit.framework/UIKit'),
  encryption(1),
  buildVersion('15.0'),
];
const READ = { loads: ['@executable_path/YTLite.dylib'], encrypted: true, minOS: '15.0' };
/** A program far over the cap, with bytes that do not compress after its load commands. */
const BIG = buildMachO(COMMANDS, { trailing: 0 });
const BIG_PROGRAM = Buffer.concat([BIG, randomBytes(400_000)]);

/** An IPA whose Info.plist names `executable`, holding `program` (null: no such file) as `name`. */
function makeApp({ program = buildMachO(COMMANDS), method = 8, executable = 'App', name = PROGRAM, plistName = 'Payload/App.app/Info.plist' } = {}) {
  const plist = { CFBundleIdentifier: 'com.example.app', ...(executable === null ? {} : { CFBundleExecutable: executable }) };
  const files = [{ name: plistName, data: encodeBplist(plist) }];
  if (program !== null) files.push({ name, data: program, method });
  // The filler keeps the program outside the 128 KB tail, as in a real IPA.
  files.push({ name: 'Payload/App.app/Assets.car', data: Buffer.alloc(200_000), method: 0 });
  return buildZip(files);
}

/** Reads `zip`; `extra` is what was asked for after the tail and Info.plist. */
async function read(zip) {
  const fetch = fakeFetch({ [URL_A]: zip });
  const facts = await createIpaReader({ fetch })(URL_A);
  const extra = fetch.requests.slice(3).map((r) => r.range.slice(6).split('-').map(Number));
  return { facts, extra };
}

test('the cap on the main program is 32 KB', () => {
  assert.equal(MAIN_PROGRAM_CAP, 32 * 1024);
});

test('reads the load commands of a stored and a deflated program with one more request', async () => {
  for (const method of [0, 8]) {
    const { facts, extra } = await read(makeApp({ method }));
    assert.deepEqual(facts.main, READ, `method ${method}`);
    assert.equal(extra.length, 1, `method ${method}`);
  }
});

test('downloads no more of a large program than the cap', async () => {
  for (const method of [0, 8]) {
    const zip = makeApp({ program: BIG_PROGRAM, method });
    const { facts, extra } = await read(zip);
    assert.deepEqual(facts.main, READ, `method ${method}`);
    assert.equal(extra.length, 1);
    const [[from, to]] = extra;
    assert.ok(to - from + 1 >= MAIN_PROGRAM_CAP && to - from + 1 < MAIN_PROGRAM_CAP + 1100, `asked for ${to - from + 1} bytes`);
  }
});

test('a fat program is read from its arm64 slice when that is inside the cap', async () => {
  const program = buildFat([{ cpu: CPU.arm, data: buildMachO([], { bits: 32 }) }, { cpu: CPU.arm64, data: buildMachO(COMMANDS) }]);
  assert.deepEqual((await read(makeApp({ program }))).facts.main, READ);
});

test('a fat program whose arm64 slice is beyond the cap is unread, and the record is kept', async () => {
  const armv7 = Buffer.concat([buildMachO([], { bits: 32 }), randomBytes(100_000)]);
  const program = buildFat([{ cpu: CPU.arm, data: armv7 }, { cpu: CPU.arm64, data: buildMachO(COMMANDS) }]);
  for (const method of [0, 8]) {
    const { facts, extra } = await read(makeApp({ program, method }));
    assert.deepEqual(facts.main, { unread: 'the slice starts beyond the bytes read' }, `method ${method}`);
    assert.equal(facts.bundleID, 'com.example.app');
    assert.equal(extra.length, 1);
  }
});

test('load commands that end beyond the cap are unread', async () => {
  const names = Array.from({ length: 100 }, () => dylib(`@rpath/${randomBytes(450).toString('hex')}.dylib`));
  const { facts } = await read(makeApp({ program: buildMachO(names) }));
  assert.deepEqual(facts.main, { unread: 'the load commands are cut short' });
});

test('a missing executable is unread and costs no request', async () => {
  for (const [options, reason] of [
    [{ executable: null }, /names no executable/],
    [{ executable: 'Gone' }, /Gone is not in the zip/],
    [{ program: null }, /App is not in the zip/],
  ]) {
    const { facts, extra } = await read(makeApp(options));
    assert.deepEqual(Object.keys(facts.main), ['unread']);
    assert.match(facts.main.unread, reason);
    assert.equal(extra.length, 0);
    assert.equal(facts.bundleID, 'com.example.app');
  }
});

test('a program that cannot be read is unread, never a failed record', async () => {
  const notMachO = await read(makeApp({ program: Buffer.from('#!/bin/sh\necho hello\n') }));
  assert.deepEqual(notMachO.facts.main, { unread: 'not a Mach-O file' });

  const garbled = makeApp({ method: 0, program: randomBytes(5000) });
  const lzma = makeApp();
  const signature = Buffer.from('504b0102', 'hex');
  for (const [zip, method] of [[garbled, 8], [lzma, 14]]) {
    for (let i = zip.indexOf(signature); i !== -1; i = zip.indexOf(signature, i + 1)) {
      if (zip.subarray(i + 46, i + 46 + zip.readUInt16LE(i + 28)).toString() === PROGRAM) zip.writeUInt16LE(method, i + 10);
    }
  }
  assert.ok((await read(garbled)).facts.main.unread);
  const packed = await read(lzma);
  assert.match(packed.facts.main.unread, /Unsupported compression method 14/);
  assert.equal(packed.extra.length, 0);
});

test('backslashes in the zip\'s names still find the program', async () => {
  const zip = makeApp({ name: 'Payload\\App.app\\App', plistName: 'Payload\\App.app\\Info.plist' });
  assert.deepEqual((await read(zip)).facts.main, READ);
});

test('no program is read when Info.plist is not, and `main` is null', async () => {
  const zip = makeApp();
  const signature = Buffer.from('504b0102', 'hex');
  zip.writeUInt16LE(14, zip.indexOf(signature) + 10); // Info.plist, packed with LZMA
  const fetch = fakeFetch({ [URL_A]: zip });
  const facts = await createIpaReader({ fetch })(URL_A);
  assert.ok(facts.unchecked);
  assert.equal(facts.main, null);
  assert.equal(fetch.requests.length, 2, 'HEAD and the tail');
});

test('host trouble on the program request is host trouble, as for any other request', async () => {
  const zip = makeApp();
  let gets = 0;
  const fetch = fakeFetch({ [URL_A]: (r) => (r.method === 'GET' && ++gets === 3 ? new Response('', { status: 429 }) : r.serve(zip)) });
  await assert.rejects(createIpaReader({ fetch })(URL_A), (e) => e instanceof HostTroubleError && e.status === 429);
});

test('the record keeps `main` at Facts version 2', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'ipa-main-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const store = openFactsStore(dir);
  const clock = fakeClock();
  const readIpa = createIpaReader({ fetch: fakeFetch({ [URL_A]: makeApp() }), now: clock.now });
  await inspect([URL_A], { store, readIpa, config: await loadConfig(), clock, factsVersion: 2 });
  const record = readFacts(dir).get(URL_A);
  assert.equal(record.status, STATUS.OK);
  assert.equal(record.factsVersion, 2);
  assert.deepEqual(record.main, READ);
});

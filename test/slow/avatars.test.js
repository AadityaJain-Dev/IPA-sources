import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { validateConfig } from '../../src/config.js';
import { runBuild } from '../../src/pipeline.js';
import { tilePNG } from '../../src/icons.js';
import { fakeFetch, fakeClock } from '../helpers/fake-host.js';

const config = validateConfig({
  aggregateURL: 'https://fastsign.dev/repo.json',
  baseURL: 'https://example.github.io/ipa-sources',
  identifierPrefix: 'io.github.example.ipa-sources',
});
const sourcesFile = JSON.parse(readFileSync(new URL('../../sources.json', import.meta.url), 'utf8'));
const avatarURL = (owner) => `https://github.com/${owner}.png?size=256`;
// Any valid PNG will do as an avatar; different seeds give different bytes.
const picture = (letter) => tilePNG(letter, letter);

/** A publish folder, an Aggregate Repo with one Entry per GitHub owner, and `build(avatars, day)`. */
function setup(owners = ['utmapp']) {
  const out = mkdtempSync(join(tmpdir(), 'avatars-'));
  const aggregate = JSON.stringify({
    apps: owners.map((owner) => ({ name: owner, bundleIdentifier: `dev.${owner}.app`, developerName: owner, version: '1', downloadURL: `https://github.com/${owner}/app/releases/download/v1/a.ipa` })),
  });
  const build = async (avatars, day = 1) => {
    const fetch = fakeFetch({ [config.aggregateURL]: () => new Response(aggregate), ...avatars });
    await runBuild({ config, out, sourcesFile, fetch, clock: fakeClock(), budget: 0, now: () => new Date(Date.UTC(2026, 11, day, 3)) });
    return fetch.requests.filter((r) => r.url.includes('.png')).map((r) => r.url);
  };
  const sourceFile = (slug) => JSON.parse(readFileSync(join(out, 'site', 'sources', `${slug}.json`), 'utf8'));
  const icon = (name) => readFileSync(join(out, 'site', 'icons', name));
  const index = () => JSON.parse(readFileSync(join(out, 'site', 'index.json'), 'utf8'));
  return { out, build, sourceFile, icon, index };
}

test('a Developer Source publishes its owner\'s avatar as its own icon', async () => {
  const { build, sourceFile, icon, index } = setup();
  await build({ [avatarURL('utmapp')]: picture('A') });
  assert.equal(sourceFile('github-utmapp').iconURL, `${config.baseURL}/icons/github-utmapp.png`);
  assert.equal(sourceFile('github-utmapp').META.repoIcon, sourceFile('github-utmapp').iconURL);
  assert.deepEqual(icon('github-utmapp.png'), picture('A'));
  assert.equal(index().sources.find((s) => s.slug === 'github-utmapp').icon, 'icons/github-utmapp.png');
});

test('a cached avatar is reused for a week, then downloaded again', async () => {
  const { build, icon } = setup();
  const url = avatarURL('utmapp');
  await build({ [url]: picture('A') }, 1);
  assert.deepEqual(await build({ [url]: picture('B') }, 7), [], 'six days on: not asked');
  assert.deepEqual(icon('github-utmapp.png'), picture('A'));
  assert.deepEqual(await build({ [url]: picture('B') }, 8), [url], 'a week on');
  assert.deepEqual(icon('github-utmapp.png'), picture('B'));
});

test('a failed download keeps the cached copy, or else publishes a tile', async () => {
  const { build, sourceFile, icon } = setup(['utmapp', 'gone']);
  await build({ [avatarURL('utmapp')]: picture('A') }, 1);
  assert.equal(sourceFile('github-gone').iconURL, `${config.baseURL}/icons/github-gone.png`);
  assert.equal(icon('github-gone.png').subarray(1, 4).toString(), 'PNG');
  const offline = () => Promise.reject(new TypeError('fetch failed'));
  await build({ [avatarURL('utmapp')]: offline, [avatarURL('gone')]: offline }, 20);
  assert.deepEqual(icon('github-utmapp.png'), picture('A'));
});

/** A 64x64 baseline JPEG: the markers a real one has, with no picture data worth looking at. */
const JPEG = Buffer.from('ffd8ffe000104a46494600010100000100010000ffc0000b080040004001011100ffda0008010100003f00d2cfffd9', 'hex');

test('a JPEG avatar is published as .jpg', async () => {
  const { build, sourceFile, icon } = setup();
  await build({ [avatarURL('utmapp')]: JPEG });
  assert.equal(sourceFile('github-utmapp').iconURL, `${config.baseURL}/icons/github-utmapp.jpg`);
  assert.deepEqual(icon('github-utmapp.jpg'), JPEG);
});

test('only a real PNG or JPEG of a sensible size is accepted', async () => {
  const resized = (width, height) => {
    const png = Buffer.from(picture('A'));
    png.writeUInt32BE(width, 16);
    png.writeUInt32BE(height, 20);
    return png;
  };
  const bad = {
    html: Buffer.from('<!doctype html><script>alert(1)</script>'),
    svg: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),
    truncated: picture('A').subarray(0, 100),
    cutjpeg: JPEG.subarray(0, -2),
    tiny: resized(1, 1),
    huge: resized(20000, 20000),
    heavy: Buffer.concat([picture('A').subarray(0, -12), Buffer.alloc(2 * 1024 * 1024), picture('A').subarray(-12)]),
  };
  const owners = Object.keys(bad);
  const { build, icon } = setup(owners);
  await build(Object.fromEntries(owners.map((o) => [avatarURL(o), bad[o]])));
  for (const owner of owners) assert.deepEqual(icon(`github-${owner}.png`), tilePNG(owner, `github-${owner}`), owner);
});

test('redirects are followed to GitHub hosts only', async () => {
  const { build, icon } = setup(['ok', 'away', 'plain']);
  const to = (location) => () => new Response(null, { status: 302, headers: { location } });
  const hosted = 'https://avatars.githubusercontent.com/u/1.png';
  const elsewhere = 'https://evilgithubusercontent.com/u/2.png';
  const insecure = 'http://avatars.githubusercontent.com/u/3.png';
  const asked = await build({
    [avatarURL('ok')]: to(hosted), [hosted]: picture('A'),
    [avatarURL('away')]: to(elsewhere), [elsewhere]: picture('B'),
    [avatarURL('plain')]: to(insecure), [insecure]: picture('C'),
  });
  assert.deepEqual(icon('github-ok.png'), picture('A'));
  assert.deepEqual(icon('github-away.png'), tilePNG('away', 'github-away'));
  assert.deepEqual(icon('github-plain.png'), tilePNG('plain', 'github-plain'));
  assert.ok(asked.includes(hosted) && !asked.includes(elsewhere) && !asked.includes(insecure));
});

test('a host that asks to slow down is left alone for the rest of the run', async () => {
  const { build } = setup(['a1', 'b2', 'c3']);
  const limited = () => new Response('slow down', { status: 429 });
  const asked = await build({ [avatarURL('a1')]: limited, [avatarURL('b2')]: limited, [avatarURL('c3')]: limited });
  assert.equal(asked.length, 1);
});

test('a host that keeps not answering is given up on for the run', async () => {
  const owners = Array.from({ length: 12 }, (_, i) => `dev${i}`);
  const { build } = setup(owners);
  const offline = () => Promise.reject(new TypeError('fetch failed'));
  const asked = await build(Object.fromEntries(owners.map((o) => [avatarURL(o), offline])));
  assert.equal(asked.length, 5);
});

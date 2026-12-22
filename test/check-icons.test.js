import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { checkIcons } from '../scripts/check-icons.js';
import { tilePNG } from '../src/icons.js';
import { fakeFetch, fakeClock } from './helpers/fake-host.js';

// Any valid PNG will do as a picture; different letters give different bytes.
const picture = (letter) => tilePNG(letter, letter);

/** An icons folder holding `saved` ({ file name: bytes }), and `check(sources, files)` against a fake network. */
function setup(saved = {}) {
  const root = mkdtempSync(join(tmpdir(), 'icons-check-'));
  const iconsDir = join(root, 'icons');
  const outDir = join(root, 'cache');
  mkdirSync(iconsDir);
  for (const [name, data] of Object.entries(saved)) writeFileSync(join(iconsDir, name), data);
  const check = async (sources, files = {}) => {
    const agents = [];
    const fake = fakeFetch(files);
    const fetch = (url, init) => {
      agents.push(init.headers['user-agent']);
      return fake(url, init);
    };
    const clock = fakeClock();
    const started = clock.now();
    const lines = [];
    const code = await checkIcons(sources, { iconsDir, outDir, fetch, userAgent: 'test-bot', delayMs: 250, clock, log: (line) => lines.push(line) });
    return { code, lines, requests: fake.requests.map((r) => r.url), agents, waited: clock.now() - started };
  };
  const out = () => (existsSync(outDir) ? readdirSync(outDir) : []);
  return { iconsDir, check, out, found: (name) => readFileSync(join(outDir, name)) };
}

const line = (lines, slug) => lines.find((l) => l.split(/\s+/).includes(slug) || l.includes(` ${slug}:`));
const URL_A = 'https://example.org/a.png';
const fromImage = (slug, url = URL_A) => ({ slug, iconFrom: { image: url } });

test('a saved icon that matches its picture is "same", and the run passes', async () => {
  const { check, out } = setup({ 'a.png': picture('A') });
  const { code, lines } = await check([fromImage('a')], { [URL_A]: picture('A') });
  assert.match(line(lines, 'a'), /^same\s+a$/);
  assert.equal(code, 0);
  assert.deepEqual(out(), []);
});

test('a changed picture is saved for the maintainer, the icon is left alone, and the run fails', async () => {
  const { check, found, iconsDir } = setup({ 'a.png': picture('A') });
  const { code, lines } = await check([fromImage('a')], { [URL_A]: picture('B') });
  assert.match(line(lines, 'a'), /^changed\s+a\b/);
  assert.equal(code, 1);
  assert.deepEqual(found('a.png'), picture('B'));
  assert.deepEqual(readFileSync(join(iconsDir, 'a.png')), picture('A'));
});

test('the catalog form takes the catalog\'s iconURL, else META.repoIcon', async () => {
  const { check } = setup({ 'a.png': picture('A'), 'b.png': picture('B') });
  const catalog = (value) => Buffer.from(`\uFEFF${JSON.stringify(value)}`);
  const { code, requests } = await check(
    [{ slug: 'a', iconFrom: { catalog: 'https://a.example/repo.json' } }, { slug: 'b', iconFrom: { catalog: 'https://b.example/repo.json' } }],
    {
      'https://a.example/repo.json': catalog({ iconURL: 'https://a.example/a.png', META: { repoIcon: 'https://a.example/other.png' } }),
      'https://a.example/a.png': picture('A'),
      'https://b.example/repo.json': catalog({ META: { repoIcon: 'https://b.example/b.png' } }),
      'https://b.example/b.png': picture('B'),
    },
  );
  assert.equal(code, 0);
  assert.deepEqual(requests, ['https://a.example/repo.json', 'https://a.example/a.png', 'https://b.example/repo.json', 'https://b.example/b.png']);
});

test('the telegram form takes the og:image of the t.me page', async () => {
  const { check } = setup({ 'a.jpg': picture('A') });
  const page = '<html><head><meta property="og:title" content="A"><meta property="og:image" content="https://cdn.example/file/x?a=1&amp;b=2"></head></html>';
  const { code, requests } = await check([{ slug: 'a', iconFrom: { telegram: 'some channel/?' } }], {
    'https://t.me/some%20channel%2F%3F': Buffer.from(page),
    'https://cdn.example/file/x?a=1&b=2': picture('A'),
  });
  assert.equal(code, 0);
  assert.equal(requests.length, 2);
});

test('the github form takes the owner\'s avatar, following its redirect', async () => {
  const { check } = setup({ 'a.png': picture('A') });
  const { code, requests } = await check([{ slug: 'a', iconFrom: { github: 'some owner' } }], {
    'https://github.com/some%20owner.png?size=256': () => new Response(null, { status: 302, headers: { location: 'https://avatars.githubusercontent.com/u/1' } }),
    'https://avatars.githubusercontent.com/u/1': picture('A'),
  });
  assert.equal(code, 0);
  assert.equal(requests.length, 2);
});

test('a picture that cannot be had is "unreachable" with the reason, which alone does not fail the run', async () => {
  const slugs = ['gone', 'offline', 'huge', 'insecure', 'loop', 'noicon', 'notjson', 'nopage', 'httpicon'];
  const { check, out } = setup(Object.fromEntries(slugs.map((slug) => [`${slug}.png`, picture('A')])));
  const url = (slug) => `https://${slug}.example/x`;
  const redirect = (location) => () => new Response(null, { status: 302, headers: { location } });
  const catalog = (slug) => ({ slug, iconFrom: { catalog: url(slug) } });
  const { code, lines, requests } = await check(
    [
      ...['gone', 'offline', 'huge', 'insecure', 'loop'].map((slug) => fromImage(slug, url(slug))),
      catalog('noicon'),
      catalog('notjson'),
      { slug: 'nopage', iconFrom: { telegram: 'nopage' } },
      catalog('httpicon'),
    ],
    {
      [url('offline')]: () => Promise.reject(new TypeError('fetch failed', { cause: new Error('getaddrinfo ENOTFOUND offline.example') })),
      [url('huge')]: Buffer.alloc(5 * 1024 * 1024 + 1),
      [url('insecure')]: redirect('http://insecure.example/x'),
      [url('loop')]: redirect(url('loop')),
      [url('noicon')]: Buffer.from('{"apps":[]}'),
      [url('notjson')]: Buffer.from('<!doctype html>'),
      'https://t.me/nopage': Buffer.from('<html></html>'),
      [url('httpicon')]: Buffer.from('{"iconURL":"http://httpicon.example/a.png"}'),
    },
  );
  const reasons = {
    gone: /HTTP 404/, offline: /ENOTFOUND/, huge: /5 MB/, insecure: /HTTPS/, loop: /redirects/,
    noicon: /no icon/, notjson: /not JSON/, nopage: /og:image/, httpicon: /HTTPS/,
  };
  for (const [slug, reason] of Object.entries(reasons)) {
    assert.match(line(lines, slug), /^unreachable\s/, slug);
    assert.match(line(lines, slug), reason, slug);
  }
  assert.equal(code, 0);
  assert.ok(requests.every((r) => r.startsWith('https:')));
  assert.deepEqual(out(), []);
});

test('a saved icon without iconFrom fails the run, a tile Source is not listed, and counts end the report', async () => {
  const { check } = setup({ 'a.png': picture('A'), 'b.jpg': picture('B') });
  const { code, lines } = await check([fromImage('a'), { slug: 'b' }, { slug: 'tile' }], { [URL_A]: picture('A') });
  assert.match(line(lines, 'b'), /^no iconFrom\s+b$/);
  assert.equal(lines.length, 3);
  assert.equal(lines.at(-1), '1 same, 0 changed, 0 unreachable, 1 no iconFrom');
  assert.equal(code, 1);
});

test('requests run one at a time, the delay apart, with the bot User-Agent', async () => {
  const { check } = setup({ 'a.png': picture('A'), 'b.png': picture('A') });
  let open = 0;
  const answer = async () => {
    assert.equal((open += 1), 1);
    await new Promise((resolve) => setImmediate(resolve));
    open -= 1;
    return new Response(picture('A'));
  };
  const { code, waited, agents } = await check([fromImage('a'), fromImage('b', 'https://example.org/b.png')], {
    [URL_A]: answer,
    'https://example.org/b.png': answer,
  });
  assert.equal(code, 0);
  assert.equal(waited, 250);
  assert.deepEqual(agents, ['test-bot', 'test-bot']);
});

test('a catalog file may be bigger than a picture (AppTesters publishes over 10 MB), up to 40 MB', async () => {
  const { check } = setup({ 'a.png': picture('A'), 'b.png': picture('A') });
  const catalog = (size) => Buffer.from(`{"iconURL":"${URL_A}"}`.padEnd(size));
  const { lines } = await check(
    [{ slug: 'a', iconFrom: { catalog: 'https://a.example/repo.json' } }, { slug: 'b', iconFrom: { catalog: 'https://b.example/repo.json' } }],
    { 'https://a.example/repo.json': catalog(12 * 1024 * 1024), 'https://b.example/repo.json': catalog(40 * 1024 * 1024 + 1), [URL_A]: picture('A') },
  );
  assert.match(line(lines, 'a'), /^same\s/);
  assert.match(line(lines, 'b'), /^unreachable\s.*40 MB/);
});

test('a host that asks to slow down is not asked again in the run; its other Sources are "unreachable"', async () => {
  const statuses = [403, 429, 503];
  for (const status of statuses) {
    const { check } = setup({ 'a.png': picture('A'), 'b.png': picture('A'), 'c.png': picture('A'), 'd.png': picture('A') });
    const moved = () => new Response(null, { status: 302, headers: { location: 'https://busy.example/c.png' } });
    const { code, lines, requests } = await check(
      [
        fromImage('a', 'https://busy.example/a.png'),
        fromImage('b', 'https://busy.example/b.png'),
        fromImage('c', 'https://other.example/c.png'),
        fromImage('d', URL_A),
      ],
      { 'https://busy.example/a.png': () => new Response('slow down', { status }), 'https://other.example/c.png': moved, [URL_A]: picture('A') },
    );
    assert.deepEqual(requests, ['https://busy.example/a.png', 'https://other.example/c.png', URL_A]);
    assert.match(line(lines, 'a'), new RegExp(`^unreachable\\s+a: HTTP ${status}$`));
    for (const slug of ['b', 'c']) assert.match(line(lines, slug), new RegExp(`^unreachable.*busy\\.example answered HTTP ${status}`));
    assert.match(line(lines, 'd'), /^same\s/);
    assert.equal(code, 0);
  }
});

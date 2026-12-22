#!/usr/bin/env node
// `npm run icons:check`: compares each saved Source Icon with the picture its `iconFrom` names (docs/design.md
// "Source icons"). It only reports: nothing in icons/ is changed. It runs locally, never on GitHub Actions.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadConfig } from '../src/config.js';
import { loadSources } from '../src/sources.js';

const EXTENSIONS = ['png', 'jpg'];
const MAX_PICTURE_MB = 5;
/** Catalog files list every app: AppTesters' is over 10 MB. */
const MAX_CATALOG_MB = 40;
const TIMEOUT_MS = 15_000;
const MAX_REDIRECTS = 5;

/** Why a picture could not be had. */
class Unreachable extends Error {}

const sha256 = (data) => createHash('sha256').update(data).digest('hex');

/** The extension for a changed picture, from its first bytes; 'bin' for anything that is not a PNG or JPEG. */
function extensionOf(data) {
  if (data.subarray(0, 4).toString('latin1') === '\x89PNG') return 'png';
  return data[0] === 0xff && data[1] === 0xd8 ? 'jpg' : 'bin';
}

/** A GET of at most `maxMB` that follows redirects over HTTPS only. Returns the bytes and the address they came from. */
async function download(address, { fetch, userAgent, wait }, maxMB = MAX_PICTURE_MB) {
  if (!URL.canParse(address) || new URL(address).protocol !== 'https:') throw new Unreachable('not an HTTPS link');
  let url = new URL(address);
  const signal = () => AbortSignal.timeout(TIMEOUT_MS);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    await wait();
    const response = await fetch(url.href, { headers: { 'user-agent': userAgent }, signal: signal(), redirect: 'manual' });
    const location = response.status >= 300 && response.status < 400 ? response.headers.get('location') : null;
    if (location) {
      await response.body?.cancel();
      url = new URL(location, url);
      if (url.protocol !== 'https:') throw new Unreachable('redirected away from HTTPS');
      continue;
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new Unreachable(`HTTP ${response.status}`);
    }
    const chunks = [];
    let size = 0;
    for await (const chunk of response.body ?? []) {
      size += chunk.length;
      if (size > maxMB * 1024 * 1024) throw new Unreachable(`bigger than ${maxMB} MB`);
      chunks.push(chunk);
    }
    return { data: Buffer.concat(chunks), url };
  }
  throw new Unreachable('too many redirects');
}

/** The address a catalog file gives as its own icon: its `iconURL`, else `META.repoIcon`. */
async function catalogIcon(address, options) {
  const { data, url } = await download(address, options, MAX_CATALOG_MB);
  let catalog;
  try {
    catalog = JSON.parse(new TextDecoder().decode(data));
  } catch {
    throw new Unreachable('the catalog is not JSON');
  }
  const icon = catalog?.iconURL || catalog?.META?.repoIcon;
  if (typeof icon !== 'string' || !URL.canParse(icon, url)) throw new Unreachable('the catalog sets no icon');
  return new URL(icon, url).href;
}

/** The address of a Telegram channel's photo: the `og:image` of its t.me page. The image link itself expires. */
async function telegramPhoto(handle, options) {
  const { data } = await download(`https://t.me/${encodeURIComponent(handle)}`, options);
  const image = /<meta\s+property="og:image"\s+content="([^"]+)"/.exec(data.toString('utf8'))?.[1];
  if (!image) throw new Unreachable('the t.me page has no og:image');
  return image.replaceAll('&amp;', '&');
}

/** Where the picture of an `iconFrom` is now. */
function pictureURL({ catalog, telegram, image, github }, options) {
  if (catalog) return catalogIcon(catalog, options);
  if (telegram) return telegramPhoto(telegram, options);
  return image ?? `https://github.com/${encodeURIComponent(github)}.png?size=256`;
}

/**
 * Logs one line per Source that has an `iconFrom` or a saved icon, then the counts. A changed picture is written
 * to `outDir` as <slug>.<ext>. Requests run one at a time, `delayMs` apart. Downloads are untrusted data: they
 * are hashed and saved, never decoded or run. Returns the exit code: 1 when anything is changed or has no
 * `iconFrom`.
 */
export async function checkIcons(sources, { iconsDir, outDir, fetch, userAgent, delayMs, clock, log }) {
  let asked = false;
  const wait = async () => {
    if (asked) await clock.sleep(delayMs);
    asked = true;
  };
  const options = { fetch, userAgent, wait };
  const counts = { same: 0, changed: 0, unreachable: 0, 'no iconFrom': 0 };
  const report = (status, slug, note = '') => {
    counts[status] += 1;
    log(`${status.padEnd(11)}  ${slug}${note}`);
  };
  rmSync(outDir, { recursive: true, force: true }); // only this run's changed pictures are left to look at
  for (const { slug, iconFrom } of sources) {
    const saved = EXTENSIONS.map((ext) => join(iconsDir, `${slug}.${ext}`)).find((path) => existsSync(path));
    if (!iconFrom) {
      if (saved) report('no iconFrom', slug);
      continue;
    }
    let data;
    try {
      ({ data } = await download(await pictureURL(iconFrom, options), options));
    } catch (error) {
      report('unreachable', slug, `: ${error.cause?.message || error.message}`);
      continue;
    }
    if (saved && sha256(data) === sha256(readFileSync(saved))) {
      report('same', slug);
    } else {
      mkdirSync(outDir, { recursive: true });
      const path = join(outDir, `${slug}.${extensionOf(data)}`);
      writeFileSync(path, data);
      report('changed', slug, `: see ${path}`);
    }
  }
  log(Object.entries(counts).map(([status, n]) => `${n} ${status}`).join(', '));
  return counts.changed || counts['no iconFrom'] ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const { ipaReads } = await loadConfig();
  const { bySlug } = loadSources(JSON.parse(readFileSync(join(root, 'sources.json'), 'utf8')));
  process.exitCode = await checkIcons([...bySlug.values()], {
    iconsDir: join(root, 'icons'),
    outDir: join(root, '.cache', 'icons-check'),
    fetch: globalThis.fetch,
    userAgent: ipaReads.userAgent,
    delayMs: ipaReads.delayMs,
    clock: { sleep },
    log: console.log,
  });
}

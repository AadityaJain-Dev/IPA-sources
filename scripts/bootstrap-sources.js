#!/usr/bin/env node
// One-time helper: drafts sources.json from a downloaded repo.json, for a human to review.
// Usage: node scripts/bootstrap-sources.js <repo.json> [--out sources.json]
// Slugs become permanent once published, so review names and slugs before the first publish.
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { downloadOrigin, loadSources } from '../src/sources.js';
import { slugify } from '../src/text.js';

// Names for origins whose developerName isn't the Source's name (taken from the fastsign.dev Source list).
const KNOWN_NAMES = {
  'host:fastsign.dev': 'FastSign',
  'github:neoncat-og/trollstore-ipas': 'Neoncat-OG TrollStore IPAs',
  'github:swaggyp36000/trollstore-ipas': 'swaggyP36000 TrollStore IPAs',
  'host:ipa.cypwn.xyz': 'CyPwn IPA Library',
  'github:quarksources/quarksources.github.io': 'Quantum Source',
  'github:wuxu1/wuxu1.github.io': "WuXu's Library",
  'github:randomblock1/randomsource': 'Randomblock1',
  'github:randomblock1/altstore': 'Randomblock1 AltStore',
  'github:ramramzz/descfsr': 'ramramzz',
  'github:nexsideloading/app-source': 'NexSideloading',
  'host:bunduuk.github.io': 'bunduuk',
  'host:cdn.altstore.io': 'AltStore',
  'host:source.ryuksign.com': 'RyukSign',
  'host:fouadraheb.com': 'Fouad Raheb',
};

// File-sharing hosts: many unrelated Sources upload there, so they never identify a Source.
const GENERIC_HOSTS = new Set([
  'files.catbox.moe',
  'f000.backblazeb2.com',
  '27man-my.sharepoint.com',
  'www.dropbox.com',
  'archive.org',
  's3.us-east-2.amazonaws.com',
  'tempweb.nullsusercontent.com',
  'files.ipaspot.app',
]);

// An app's own release pages: many Sources link to them, so they don't identify a Source either.
const APP_RELEASE_ORIGINS = new Set(['github:utmapp/utm', 'github:provenance-emu/provenance']);

const MIN_ENTRIES = 3;
const MIN_BUNDLES = 3; // an origin with fewer distinct apps is usually one app's own releases
const DOMINANT_SHARE = 0.9;

function dominantDeveloper(entries) {
  const counts = new Map();
  for (const entry of entries) counts.set(entry.developerName, (counts.get(entry.developerName) ?? 0) + 1);
  const [name, count] = [...counts].sort((a, b) => b[1] - a[1])[0];
  const usable = typeof name === 'string' && !name.includes(' / ') && !/ x CyPwn$/.test(name);
  return usable && count / entries.length >= DOMINANT_SHARE ? name.trim() : null;
}

function website(origin, developer, rule) {
  const [kind, value] = origin.split(/:(.*)/s);
  if (kind === 'telegram') return developer?.startsWith('@') ? `https://t.me/${developer.slice(1)}` : undefined;
  if (kind === 'github') return `https://github.com/${rule?.github ?? value}`;
  return `https://${value}`;
}

function matchRule(origin, entries) {
  const [kind, value] = origin.split(/:(.*)/s);
  if (kind === 'github') {
    // Keep the original spelling of owner/repo for readability; matching is case-insensitive.
    const url = new URL(entries[0].downloadURL);
    return { github: url.pathname.split('/').filter(Boolean).slice(0, 2).join('/') };
  }
  return { [kind]: value };
}

/** Proposes Source records from Entries. Returns { sources, skipped } (skipped origins end up Unclassified). */
export function proposeSources(entries) {
  const byOrigin = new Map();
  for (const entry of entries) {
    const origin = downloadOrigin(entry.downloadURL);
    if (!origin) continue;
    if (!byOrigin.has(origin)) byOrigin.set(origin, []);
    byOrigin.get(origin).push(entry);
  }

  const sources = [];
  const skipped = [];
  const usedSlugs = new Set(['unclassified']);
  const ordered = [...byOrigin].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
  for (const [origin, list] of ordered) {
    const kind = origin.startsWith('telegram:') ? 'telegram' : 'repository';
    const bundles = new Set(list.map((entry) => entry.bundleIdentifier)).size;
    const host = origin.startsWith('host:') ? origin.slice(5) : null;
    const wanted =
      KNOWN_NAMES[origin] ||
      kind === 'telegram' ||
      (!GENERIC_HOSTS.has(host) &&
        !APP_RELEASE_ORIGINS.has(origin) &&
        list.length >= MIN_ENTRIES &&
        bundles >= MIN_BUNDLES);
    if (!wanted) {
      skipped.push({ origin, entries: list.length, bundles });
      continue;
    }
    const developer = dominantDeveloper(list);
    const name = KNOWN_NAMES[origin] ?? developer ?? origin.split(/:(.*)/s)[1];
    let slug = slugify(name, { maxLength: 40 }) || slugify(origin, { maxLength: 40 });
    for (let n = 2; usedSlugs.has(slug); n += 1) slug = `${slugify(name, { maxLength: 37 })}-${n}`;
    usedSlugs.add(slug);
    const rule = matchRule(origin, list);
    const record = { slug, name, kind, match: [rule] };
    const site = website(origin, developer, rule);
    if (site) record.website = site;
    record._review = { entries: list.length, apps: bundles, origin };
    sources.push(record);
  }
  return { sources, skipped };
}

async function run([input, ...rest]) {
  if (!input) {
    console.error('Usage: node scripts/bootstrap-sources.js <repo.json> [--out sources.json]');
    return 1;
  }
  const outIndex = rest.indexOf('--out');
  const out = outIndex >= 0 ? rest[outIndex + 1] : 'sources.json';
  const repo = JSON.parse(await readFile(input, 'utf8'));
  const { sources, skipped } = proposeSources(repo.apps);

  const file = {
    $comment:
      'Source mapping. Slugs are permanent once published. Generated by scripts/bootstrap-sources.js, then reviewed by hand.',
    sources: sources.map(({ _review, ...source }) => source),
    variantOverrides: [],
  };
  loadSources(file); // fail loudly if the draft is invalid
  await writeFile(out, `${JSON.stringify(file, null, 2)}\n`);

  const covered = sources.reduce((sum, source) => sum + source._review.entries, 0);
  console.log(`Wrote ${sources.length} Sources to ${out}: ${covered} of ${repo.apps.length} Entries.`);
  console.log('\nslug | name | kind | entries | apps | origin');
  for (const source of sources) {
    const r = source._review;
    console.log(`${source.slug} | ${source.name} | ${source.kind} | ${r.entries} | ${r.apps} | ${r.origin}`);
  }
  const rest_ = skipped.reduce((sum, item) => sum + item.entries, 0);
  console.log(`\n${skipped.length} origins (${rest_} Entries) go to Unclassified.`);
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await run(process.argv.slice(2));
}

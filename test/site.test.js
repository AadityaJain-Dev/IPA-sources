import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIndex, renderReport, renderSeedReport, escapeHTML, escapeMarkdown } from '../src/site.js';

const index = buildIndex({
  generatedAt: '2026-12-22T03:00:00.000Z',
  entryCount: 16135,
  sources: [
    { slug: 'evil', name: '<img src=x onerror=alert(1)> "Evil"', kind: 'telegram', url: 'https://example.github.io/x/sources/evil.json', apps: 3, entries: 5, unverified: 1, trust: 'caution', cautionReason: 'Bundles ads', icon: 'icons/evil.png', extra: 'dropped' },
    { slug: 'unclassified', name: 'Unclassified', kind: 'mixed', url: 'https://example.github.io/x/sources/unclassified.json', apps: 9, entries: 12, unverified: 0 },
  ],
});

test('index.json has the run summary and one record per Source', () => {
  assert.deepEqual(index.aggregate, { entries: 16135 });
  assert.deepEqual(Object.keys(index.sources[0]), ['slug', 'name', 'kind', 'url', 'apps', 'entries', 'unverified', 'trust', 'trustReason', 'cautionReason', 'icon', 'lastRead']);
  assert.equal(index.sources[1].trustReason, null, 'a Source with no reason gets null');
  assert.equal(index.sources[1].lastRead, null, 'a Source no feed lists into gets null');
});

test('the report lists what needs attention, escaped', () => {
  const report = renderReport({
    generatedAt: '2026-12-22T03:00:00.000Z',
    entryCount: 10,
    unclassified: 2,
    unknownTrustSlugs: ['gone-source'],
    unratedSlugs: ['new-channel'],
    sources: [{ apps: 3, unverified: 1 }],
    inspection: { total: 4, done: 3, ok: 2, failed: 1, unreadable: 0, failures: [{ status: 'failed', tries: 1, reason: 'HTTP 404', url: 'https://h/a|b.ipa' }], skippedHosts: [{ host: 'slow.example', notRead: 1, reason: 'HTTP 503' }], stoppedReason: null },
    corrections: { minOSVersion: 2, size: 3, bundleID: 1, version: 0 },
    unknownOrigins: [['host:new.example', 4]],
    unknownLibraries: ['ytkace'],
    newVariants: [{ source: 'tubevault', name: 'YTKACE', id: 'com.google.ios.youtube.ytkace', fingerprint: 'ytkace|ext' }],
    dropped: [{ source: 'kamohacks', name: 'Broken Icon', problems: ['iconURL is not a valid URL'] }],
  });
  assert.match(report, /Read this run: 3 of 4/);
  assert.match(report, /https:\/\/h\/a\\\|b\.ipa/);
  assert.match(report, /slow\.example: 1 not read/);
  assert.match(report, /host:new\.example: 4/);
  assert.match(report, /com\.google\.ios\.youtube\.ytkace/);
  assert.match(report, /Broken Icon: iconURL is not a valid URL/);
  assert.match(report, /trust\.json[^\n]*\n\n- gone-source/);
  assert.match(report, /no Trust Level[^\n]*\n\n- new-channel/);
  assert.match(report, /Minimum iOS: 2 · size: 3 · bundle ID: 1/);
});

test('escaping helpers', () => {
  assert.equal(escapeHTML(`<a href='x'>&</a>`), '&lt;a href=&#39;x&#39;&gt;&amp;&lt;/a&gt;');
  assert.equal(escapeMarkdown('a|b\n*c*'), 'a\\|b \\*c\\*');
});

test('the seed report shows where every IPA stands, per host', () => {
  const report = renderSeedReport({
    done: 2, total: 3, ok: 1, failed: 1, unreadable: 0, stoppedReason: null, skippedHosts: [],
    unreachableHosts: [{ host: 'github.com', notRead: 5, nextCheckAt: '2026-12-29T00:00:00Z', reason: 'HEAD: timed out' }],
    totals: {
      urls: 10, ok: 8, failed: 1, unreadable: 0, neverTried: 1, outdated: 0, factsVersion: 1,
      damaged: [{ url: 'https://x.com/a.ipa', damaged: 'Info.plist is not where the file list says' }],
      problems: [{ url: 'https://x.com/b.ipa', status: 'failed', reason: 'Not a zip', tries: 1, nextTryAt: '2026-12-23T00:00:00Z' }],
      byHost: { 'github.com': { ok: 5, failed: 1, unreadable: 0, neverTried: 1, outdated: 0 }, 'x.com': { ok: 3, failed: 0, unreadable: 0, neverTried: 0, outdated: 0 } },
    },
  }, { generatedAt: '2026-12-22T00:00:00Z' });
  assert.match(report, /- ok: 8 \(damaged zips among them: 1; unchecked: 0\)/);
  assert.match(report, /\| github\.com \| 5 \| 1 \| 0 \| 1 \| 0 \|/);
  assert.doesNotMatch(report, /\| x\.com/, 'finished hosts are left out of the table');
  assert.match(report, /github\.com: 5 not read, next check 2026-12-29/);
  assert.match(report, /failed \(try 1, next 2026-12-23\): Not a zip/);
});

test('the run report lists the unknown Entry categories, escaped', () => {
  const report = renderReport({ generatedAt: 'x', sources: [], unknownCategories: [['tweaked', 2], ['<b>', 1]] });
  assert.match(report, /## Unknown Entry categories \(published as other\)\n\n- tweaked: 2\n- \\<b\\>: 1\n/);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIndex, renderIndexHTML, renderReport, escapeHTML, escapeMarkdown } from '../src/site.js';

const index = buildIndex({
  generatedAt: '2026-12-22T03:00:00.000Z',
  aggregateURL: 'https://fastsign.dev/repo.json',
  entryCount: 16135,
  sources: [
    { slug: 'evil', name: '<img src=x onerror=alert(1)> "Evil"', kind: 'telegram', url: 'https://example.github.io/x/sources/evil.json', apps: 3, entries: 5, unverified: 1, extra: 'dropped' },
    { slug: 'unclassified', name: 'Unclassified', kind: 'mixed', url: 'https://example.github.io/x/sources/unclassified.json', apps: 9, entries: 12, unverified: 0 },
  ],
});

test('index.json has the run summary and one record per Source', () => {
  assert.deepEqual(index.aggregate, { url: 'https://fastsign.dev/repo.json', entries: 16135 });
  assert.deepEqual(Object.keys(index.sources[0]), ['slug', 'name', 'kind', 'url', 'apps', 'entries', 'unverified']);
});

test('index.html escapes Source text and loads nothing external', () => {
  const html = renderIndexHTML(index);
  assert.ok(!html.includes('<img'), 'no injected markup');
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt; &quot;Evil&quot;'));
  assert.ok(!/(?:src|href)=["']?https?:/i.test(html), 'no external assets');
  assert.match(html, /Content-Security-Policy/);
  assert.match(html, /value="https:\/\/example\.github\.io\/x\/sources\/evil\.json"/);
  assert.match(html, /Bundle Identifier Check/);
  assert.match(html, /Unclassified<\/strong> mixes/);
  assert.match(html, /2026-12-22 03:00 UTC/);
  assert.match(html, /urls\.join\('\\n'\)/, 'the newline survives into the page script');
});

test('the report lists what needs attention, escaped', () => {
  const report = renderReport({
    generatedAt: '2026-12-22T03:00:00.000Z',
    entryCount: 10,
    unclassified: 2,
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
  assert.match(report, /Minimum iOS: 2 · size: 3 · bundle ID: 1/);
});

test('escaping helpers', () => {
  assert.equal(escapeHTML(`<a href='x'>&</a>`), '&lt;a href=&#39;x&#39;&gt;&amp;&lt;/a&gt;');
  assert.equal(escapeMarkdown('a|b\n*c*'), 'a\\|b \\*c\\*');
});

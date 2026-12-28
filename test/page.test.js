import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIndex } from '../src/site.js';
import { renderIndexHTML } from '../src/page/page.js';

const source = (slug, more = {}) => ({ slug, name: slug, kind: 'telegram', url: `https://example.github.io/x/sources/${slug}.json`, apps: 1, entries: 1, unverified: 0, trust: 'standard', cautionReason: null, icon: `icons/${slug}.png`, ...more });
const index = buildIndex({
  generatedAt: '2026-12-22T03:00:00.000Z',
  entryCount: 16135,
  sources: [
    source('evil', { name: '<img src=x onerror=alert(1)> "Evil"', apps: 3, entries: 5, unverified: 1, trust: 'caution', trustReason: 'Bundles <b>ads</b>', cautionReason: 'Bundles <b>ads</b>', extra: 'dropped' }),
    source('unclassified', { name: 'Unclassified', kind: 'mixed', apps: 9, entries: 12 }),
    source('bare', { apps: 2, unverified: 4, icon: null }),
    source('good', { trust: 'trusted', apps: 1 }),
    source('official', { trust: 'verified', trustReason: 'The developer\'s own host', apps: 1 }),
    source('thin', { trust: 'unverified', apps: 1 }),
  ],
});
const html = renderIndexHTML(index);
/** One Source's table row. */
const row = (slug) => html.match(new RegExp(`<tr[^>]* data-slug="${slug}"[\\s\\S]*?</tr>`))[0];

test('a second render gives the same page', () => {
  assert.equal(renderIndexHTML(index), html);
});

test('the page escapes Source text and loads nothing external', () => {
  assert.ok(!html.includes('<img src=x'), 'no injected markup');
  assert.ok(!html.includes('<b>ads'), 'the caution reason is escaped');
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt; &quot;Evil&quot;'));
  assert.ok(!/fastsign|Gigantic/i.test(html), 'no Aggregate Repo branding');
  assert.ok(!/(?:src|href)=["']?(?:https?:|\/\/)/i.test(html), 'no external assets');
  assert.ok(html.includes(`content="default-src 'none'; style-src 'self'; script-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'"`));
  assert.ok(!/<style| style=|<script(?![^>]* src=)| on[a-z]+="/i.test(html), 'nothing inline, which the policy would block');
  assert.match(html, /<link rel="stylesheet" href="styles\.css">/);
  assert.match(html, /<script type="module" src="app\.js"><\/script>/);
});

test('every Source has a row in the default order, with its icon, numbers and URL', () => {
  assert.deepEqual([...html.matchAll(/<tr[^>]* data-slug="([^"]+)"/g)].map((m) => m[1]), ['official', 'good', 'bare', 'thin', 'evil', 'unclassified']);
  assert.match(row('good'), /<img[^>]* src="icons\/good\.png"/);
  assert.doesNotMatch(row('bare'), /<img/, 'a Source with no published icon gets its initial instead');
  assert.match(row('evil'), /value="https:\/\/example\.github\.io\/x\/sources\/evil\.json"/);
  assert.match(row('evil'), /data-url="https:\/\/example\.github\.io\/x\/sources\/evil\.json"/);
  assert.match(row('evil'), /data-apps="3" data-entries="5" data-unverified="1"/);
});

test('Trust Levels and the Unverified pill', () => {
  assert.match(row('good'), />Trusted</);
  assert.match(row('evil'), />Caution</);
  assert.match(row('evil'), /Bundles &lt;b&gt;ads/);
  assert.match(row('official'), />Verified</);
  assert.match(row('thin'), />Unverified</);
  assert.doesNotMatch(row('bare'), />(Verified|Trusted|Unverified|Caution|Standard)</, 'Standard is unlabelled');
  assert.match(row('good'), /pill-green[^>]*>0</);
  assert.match(row('evil'), /pill-amber[^>]*>1</);
  assert.match(row('bare'), /pill-red[^>]*>4</);
});

test('a badge with a reason opens it in a popover; one without stays a plain label', () => {
  assert.match(row('official'), /<button type="button" class="badge badge-verified" popovertarget="why-official" aria-describedby="why-official">/);
  assert.match(row('official'), /<div popover id="why-official" role="tooltip" class="why">The developer&#39;s own host<\/div>/);
  assert.match(row('evil'), /<div popover id="why-evil" role="tooltip" class="why">Bundles &lt;b&gt;ads&lt;\/b&gt;<\/div>/);
  assert.match(row('evil'), /class="reason">Bundles &lt;b&gt;ads/, 'Caution still says why under the name');
  assert.match(row('good'), /<span class="badge badge-trusted">/);
  assert.doesNotMatch(row('good'), /popover/);
});

test('a first-time visitor gets the definitions, and the notes and update time stay', () => {
  const text = html.replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  for (const sentence of [
    'One place apps come from, such as a Telegram channel or a website. You can add each one on its own.',
    'How many different apps the source has. A modded copy of an app counts separately.',
    'Every download on offer, including older releases of an app.',
    'Downloads we haven&#39;t been able to open and look inside yet. 0 means all were checked.',
    'A source holding one person&#39;s or team&#39;s own releases from GitHub.',
    'Downloads from file-sharing sites where we don&#39;t know who made them.',
    'The maintainer&#39;s own rating of a source. Verified is the developer&#39;s own; Trusted is well regarded; Unverified is little reviewed; Caution has known problems. Hover or tap a rating to see why.',
  ]) assert.ok(text.includes(sentence), sentence);
  assert.doesNotMatch(row('unclassified'), />mixed</, 'no extra tag beside Unclassified');
  assert.doesNotMatch(text, /Builds/);
  assert.match(html, /Bundle Identifier Check/);
  assert.match(html, /Unclassified<\/strong> mixes/);
  assert.match(html, /<strong>Developer<\/strong> Source/);
  assert.match(html, /2026-12-22 03:00 UTC/);
  assert.match(text, /16,135/);
});

test('the filters are all there', () => {
  for (const id of ['q', 'f-trusted', 'f-verified', 'f-apps', 'f-versions', 'all', 'none', 'list', 'copyall', 'count']) assert.ok(html.includes(`id="${id}"`), id);
  assert.deepEqual([...html.matchAll(/data-type="([a-z]+)"/g)].map((m) => m[1]), ['telegram', 'repository', 'website', 'developer', 'mixed']);
});

test('a Source not read for more than 14 days says so under its name', () => {
  const read = (lastRead) => renderIndexHTML(buildIndex({ generatedAt: '2026-12-22T03:00:00.000Z', entryCount: 1, sources: [source('old', { lastRead })] }));
  assert.match(read('2026-12-07'), /<span class="name">old<\/span><span class="stale">Not updated since 2026-12-07<\/span>/);
  for (const lastRead of ['2026-12-08', '2026-12-22', null, undefined]) assert.doesNotMatch(read(lastRead), /Not updated since/, String(lastRead));
});

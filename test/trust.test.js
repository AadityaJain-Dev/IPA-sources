import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DEVELOPER_DEFAULT, loadTrust, TrustError } from '../src/trust.js';

test('a listed Source gets its Trust Level and reason; Caution must give a reason', () => {
  const trust = loadTrust({
    altstore: { level: 'verified', reason: 'Official host' },
    ipavault: { level: 'trusted' },
    kamohacks: { level: 'standard' },
    spyg: { level: 'unverified', reason: 'Little reviewed' },
    glesign: { level: 'caution', reason: ' Bundles ads ' },
  });
  assert.deepEqual(trust.of('altstore'), { trust: 'verified', trustReason: 'Official host', cautionReason: null });
  assert.deepEqual(trust.of('ipavault'), { trust: 'trusted', trustReason: null, cautionReason: null });
  assert.deepEqual(trust.of('kamohacks'), { trust: 'standard', trustReason: null, cautionReason: null });
  assert.deepEqual(trust.of('spyg'), { trust: 'unverified', trustReason: 'Little reviewed', cautionReason: null });
  assert.deepEqual(trust.of('glesign'), { trust: 'caution', trustReason: 'Bundles ads', cautionReason: 'Bundles ads' });
});

test('a Source that is not listed is standard, unless it is a Developer Source', () => {
  const trust = loadTrust({ 'github-notrifty1': { level: 'unverified', reason: 'Re-hosts paid games' } });
  for (const [slug, kind] of [['unclassified', 'mixed'], ['constructor', 'telegram'], ['ipavault', undefined]]) {
    assert.deepEqual(trust.of(slug, kind), { trust: 'standard', trustReason: null, cautionReason: null }, slug);
  }
  assert.deepEqual(trust.of('github-utmapp', 'developer'), { ...DEVELOPER_DEFAULT });
  assert.equal(trust.of('github-utmapp', 'developer').trust, 'verified');
  assert.deepEqual(trust.of('github-notrifty1', 'developer'), { trust: 'unverified', trustReason: 'Re-hosts paid games', cautionReason: null });
  assert.equal(trust.rated('github-notrifty1'), true);
  assert.equal(trust.rated('github-utmapp'), false);
});

for (const [label, file, message] of [
  ['a missing file', null, /trust\.json/],
  ['a list', [], /trust\.json/],
  ['an entry that is not an object', { ipavault: 'trusted' }, /ipavault/],
  ['an unknown level', { ipavault: { level: 'great' } }, /ipavault.*"great"/],
  ['no level', { ipavault: {} }, /ipavault/],
  ['Caution without a reason', { glesign: { level: 'caution' } }, /glesign.*reason/],
  ['Caution with a blank reason', { glesign: { level: 'caution', reason: '  ' } }, /glesign.*reason/],
  ['a reason over two lines', { glesign: { level: 'caution', reason: 'a\nb' } }, /glesign.*reason/],
  ['a blank reason on another level', { ipavault: { level: 'trusted', reason: ' ' } }, /ipavault.*reason/],
  ['a reason that is not text', { ipavault: { level: 'verified', reason: 5 } }, /ipavault.*reason/],
  ['a reason over two lines on another level', { ipavault: { level: 'unverified', reason: 'a\nb' } }, /ipavault.*reason/],
]) {
  test(`loadTrust rejects ${label}`, () => {
    assert.throws(() => loadTrust(file), (error) => error instanceof TrustError && message.test(error.message));
  });
}

test('listed slugs that match no Source are named', () => {
  const trust = loadTrust({ ipavault: { level: 'trusted' }, gone: { level: 'standard' }, 'github-nobody': { level: 'trusted' } });
  assert.deepEqual(trust.unknownSlugs(['ipavault', 'unclassified']), ['github-nobody', 'gone']);
});

test('the committed trust.json lists every Source in sources.json, plus only Unclassified and Developer Sources', async () => {
  const read = async (name) => JSON.parse(await readFile(new URL(`../${name}`, import.meta.url), 'utf8'));
  const { sources } = await read('sources.json');
  const file = await read('trust.json');
  const trust = loadTrust(file);
  const slugs = sources.map((s) => s.slug);
  assert.deepEqual(slugs.filter((slug) => !Object.hasOwn(file, slug)), []);
  assert.deepEqual(trust.unknownSlugs(slugs).filter((slug) => slug !== 'unclassified' && !slug.startsWith('github-')), []);
});

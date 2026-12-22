import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { proposeSources } from '../scripts/bootstrap-sources.js';
import { loadSources } from '../src/sources.js';

const fixture = JSON.parse(await readFile(new URL('./fixtures/repo.json', import.meta.url), 'utf8'));

test('proposeSources drafts Telegram, repository and known Sources, and skips app release pages', () => {
  // A repository needs >= 3 Entries for >= 3 different apps; give AppTesters a third app.
  const fitia = fixture.apps.find((entry) => entry.name === 'Fitia');
  const extra = { ...fitia, name: 'Other', bundleIdentifier: 'com.example.other', downloadURL: fitia.downloadURL.replace('Fitia', 'Other') };
  const { sources, skipped } = proposeSources([...fixture.apps, extra]);
  const bySlug = Object.fromEntries(sources.map((source) => [source.slug, source]));

  assert.equal(bySlug.ipavault.name, '@ipavault');
  assert.equal(bySlug.ipavault.kind, 'telegram');
  assert.equal(bySlug.ipavault.website, 'https://t.me/ipavault');
  assert.deepEqual(bySlug.ipavault.match, [{ telegram: 'ipavault' }]);

  assert.equal(bySlug['apptesters-ipa-repo'].name, 'AppTesters IPA Repo');
  assert.deepEqual(bySlug['apptesters-ipa-repo'].match, [{ github: 'apptesters-org/AppTesters_Repo' }]);
  assert.equal(bySlug['apptesters-ipa-repo'].website, 'https://github.com/apptesters-org/AppTesters_Repo');

  assert.equal(bySlug.fastsign, undefined); // left out on purpose: a single Entry is not enough to be a Source
  assert.equal(bySlug['cypwn-ipa-library'].kind, 'repository');

  // TubeVault has only 2 Entries for 1 app in the fixture: not enough to count as a Source.
  assert.ok(skipped.some((item) => item.origin === 'host:repo.ballermc.com'));
  assert.ok(skipped.some((item) => item.origin === 'github:utmapp/utm'));

  // The draft is a valid sources.json.
  assert.doesNotThrow(() => loadSources({ sources: sources.map(({ _review, ...source }) => source) }));
});

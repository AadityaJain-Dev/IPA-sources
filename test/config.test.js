import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig, validateConfig, ConfigError } from '../src/config.js';

const minimal = {
  aggregateURL: 'https://fastsign.dev/repo.json',
  baseURL: 'https://example.github.io/IPA-sources/',
  identifierPrefix: 'io.github.example.ipa-sources',
};

test('the real config.json loads and validates', async () => {
  const config = await loadConfig();
  assert.equal(config.aggregateURL, 'https://fastsign.dev/repo.json');
  assert.equal(config.ipaReads.concurrency['github.com'], 6);
  assert.ok(Object.isFrozen(config.ipaReads));
});

test('defaults fill missing optional settings and baseURL loses its trailing slash', () => {
  const config = validateConfig(minimal);
  assert.equal(config.baseURL, 'https://example.github.io/IPA-sources');
  assert.equal(config.minEntryRatio, 0.5);
  assert.equal(config.ipaReads.concurrency.default, 2);
  assert.deepEqual(config.ignoredLibraries, []);
});

test('nested overrides merge instead of replacing whole sections', () => {
  const config = validateConfig({ ...minimal, ipaReads: { maxPerRun: 10 } });
  assert.equal(config.ipaReads.maxPerRun, 10);
  assert.equal(config.ipaReads.maxTries, 3);
  assert.equal(config.hostBackoff.recheckAfterDays, 7);
});

test('library and maker names are lower-cased', () => {
  const config = validateConfig({ ...minimal, ignoredLibraries: ['LibSubstrate'], makers: ['IPAVault'] });
  assert.deepEqual(config.ignoredLibraries, ['libsubstrate']);
  assert.deepEqual(config.makers, ['ipavault']);
});

for (const [label, patch] of [
  ['missing aggregateURL', { aggregateURL: undefined }],
  ['http baseURL', { baseURL: 'http://example.com' }],
  ['uppercase identifierPrefix', { identifierPrefix: 'IO.GitHub.x' }],
  ['ratio above 1', { minEntryRatio: 2 }],
  ['invalid strip pattern', { stripDescriptionPatterns: ['('] }],
  ['zero concurrency', { ipaReads: { concurrency: { default: 0 } } }],
  ['non-string maker', { makers: [42] }],
]) {
  test(`rejects ${label}`, () => {
    assert.throws(() => validateConfig({ ...minimal, ...patch }), ConfigError);
  });
}

test('loadConfig reports an unreadable file clearly', async () => {
  await assert.rejects(loadConfig(new URL('file:///definitely/missing/config.json')), /Could not read config/);
});

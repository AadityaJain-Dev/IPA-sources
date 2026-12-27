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

test('passes: missing means the four built-in budgets, and each can be overridden', () => {
  assert.deepEqual(validateConfig(minimal).passes, {
    tweakFiles: { maxPerRun: 300 },
    settingsBundles: { maxPerRun: 300 },
    extensionTypes: { maxPerRun: 500 },
    appIcons: { maxPerRun: 200 },
  });
  const config = validateConfig({ ...minimal, passes: { tweakFiles: { maxPerRun: 0 } } });
  assert.equal(config.passes.tweakFiles.maxPerRun, 0);
  assert.equal(config.passes.appIcons.maxPerRun, 200);
});

test('the real config.json names the budget of each pass', async () => {
  const { passes } = await loadConfig();
  assert.deepEqual(Object.keys(passes), ['tweakFiles', 'settingsBundles', 'extensionTypes', 'appIcons']);
});

for (const [label, passes] of [
  ['passes that is not an object', 5],
  ['null passes', null],
  ['a list of passes', []],
  ['a pass that is not an object', { tweakFiles: 3 }],
  ['a pass without maxPerRun', { other: {} }],
  ['a negative maxPerRun', { tweakFiles: { maxPerRun: -1 } }],
  ['a fractional maxPerRun', { tweakFiles: { maxPerRun: 1.5 } }],
  ['a maxPerRun that is a string', { tweakFiles: { maxPerRun: '3' } }],
]) {
  test(`rejects ${label}`, () => {
    assert.throws(() => validateConfig({ ...minimal, passes }), ConfigError);
  });
}

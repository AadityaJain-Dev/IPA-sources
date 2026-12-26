// Loads and validates config.json. See README "Repository layout" and the spec's "Config" section.
import { readFile } from 'node:fs/promises';

const DEFAULTS = {
  minEntryRatio: 0.5,
  stripDescriptionPatterns: [],
  ipaReads: {
    maxPerRun: 1000,
    concurrency: { default: 2 },
    delayMs: 250,
    timeoutMs: 60000,
    maxTries: 3,
    recheckAfterDays: 7,
    pruneAfterDays: 30,
    userAgent: 'ipa-sources-bot',
  },
  hostBackoff: { maxWaitMinutes: 30, giveUpAfterMinutes: 60, unreachableAfterTries: 3, recheckAfterDays: 7 },
  offline: { retryEverySeconds: 60, giveUpAfterMinutes: 15 },
  excludedOrigins: [],
  ignoredLibraries: [],
  makers: [],
};

export class ConfigError extends Error {}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function merge(base, extra) {
  const out = { ...base };
  for (const [key, value] of Object.entries(extra ?? {})) {
    out[key] = isPlainObject(value) && isPlainObject(base[key]) ? merge(base[key], value) : value;
  }
  return out;
}

function requireString(config, key) {
  if (typeof config[key] !== 'string' || config[key].trim() === '') {
    throw new ConfigError(`config.${key} must be a non-empty string`);
  }
}

function requirePositiveNumber(value, name) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    throw new ConfigError(`config.${name} must be a positive number`);
  }
}

function requireStringList(value, name) {
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
    throw new ConfigError(`config.${name} must be a list of strings`);
  }
}

/** Validates a config object (after defaults are applied) and returns it frozen. */
export function validateConfig(raw) {
  const config = merge(DEFAULTS, raw);

  requireString(config, 'aggregateURL');
  requireString(config, 'baseURL');
  requireString(config, 'identifierPrefix');
  for (const key of ['aggregateURL', 'baseURL']) {
    if (!/^https:\/\//.test(config[key])) throw new ConfigError(`config.${key} must start with https://`);
  }
  config.baseURL = config.baseURL.replace(/\/+$/, '');
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(config.identifierPrefix)) {
    throw new ConfigError('config.identifierPrefix must be lowercase dot-separated words, e.g. io.github.user.repo');
  }

  if (typeof config.minEntryRatio !== 'number' || config.minEntryRatio < 0 || config.minEntryRatio > 1) {
    throw new ConfigError('config.minEntryRatio must be a number between 0 and 1');
  }

  requireStringList(config.stripDescriptionPatterns, 'stripDescriptionPatterns');
  for (const pattern of config.stripDescriptionPatterns) {
    try {
      new RegExp(pattern);
    } catch (error) {
      throw new ConfigError(`config.stripDescriptionPatterns has an invalid pattern: ${error.message}`);
    }
  }

  const reads = config.ipaReads;
  for (const key of ['maxPerRun', 'delayMs', 'timeoutMs', 'maxTries', 'recheckAfterDays', 'pruneAfterDays']) {
    if (key === 'delayMs' && reads.delayMs === 0) continue;
    requirePositiveNumber(reads[key], `ipaReads.${key}`);
  }
  if (!isPlainObject(reads.concurrency)) throw new ConfigError('config.ipaReads.concurrency must be an object');
  for (const [host, limit] of Object.entries(reads.concurrency)) {
    requirePositiveNumber(limit, `ipaReads.concurrency.${host}`);
  }
  if (!reads.concurrency.default) throw new ConfigError('config.ipaReads.concurrency.default is required');
  requireString(reads, 'userAgent');

  requirePositiveNumber(config.hostBackoff.maxWaitMinutes, 'hostBackoff.maxWaitMinutes');
  requirePositiveNumber(config.hostBackoff.giveUpAfterMinutes, 'hostBackoff.giveUpAfterMinutes');
  requirePositiveNumber(config.hostBackoff.unreachableAfterTries, 'hostBackoff.unreachableAfterTries');
  requirePositiveNumber(config.hostBackoff.recheckAfterDays, 'hostBackoff.recheckAfterDays');
  requirePositiveNumber(config.offline.retryEverySeconds, 'offline.retryEverySeconds');
  requirePositiveNumber(config.offline.giveUpAfterMinutes, 'offline.giveUpAfterMinutes');

  requireStringList(config.excludedOrigins, 'excludedOrigins');
  requireStringList(config.ignoredLibraries, 'ignoredLibraries');
  requireStringList(config.makers, 'makers');
  config.ignoredLibraries = config.ignoredLibraries.map((name) => name.toLowerCase());
  config.makers = config.makers.map((name) => name.toLowerCase());

  return deepFreeze(config);
}

function deepFreeze(value) {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

/** Reads config.json (or another path) and validates it. `overrides` win over the file. */
export async function loadConfig(path = new URL('../config.json', import.meta.url), overrides = {}) {
  let raw;
  try {
    raw = JSON.parse(await readFile(path, 'utf8'));
  } catch (error) {
    throw new ConfigError(`Could not read config from ${path}: ${error.message}`);
  }
  return validateConfig(merge(raw, overrides));
}

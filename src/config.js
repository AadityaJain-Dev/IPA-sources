// Loads and validates config.json, and the settings that are not in it: BACKEND_REPO and BACKEND_DIR.
// See README "Repository layout" and the spec's "Config" section.
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { parseEnv } from 'node:util';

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
  appStore: { delayMs: 3500, retryAfterSeconds: 30, idsPerRequest: 100, recheckAfterDays: 30, minRechecksPerRun: 200 },
  hostBackoff: { maxWaitMinutes: 30, giveUpAfterMinutes: 60, unreachableAfterTries: 3, recheckAfterDays: 7 },
  offline: { retryEverySeconds: 60, giveUpAfterMinutes: 15 },
  excludedOrigins: [],
  ignoredLibraries: [],
  makers: [],
  // The most keys each pass reads in one `build` (src/passes.js).
  passes: {
    tweakFiles: { maxPerRun: 300 },
    settingsBundles: { maxPerRun: 300 },
    extensionTypes: { maxPerRun: 500 },
    appIcons: { maxPerRun: 200 },
  },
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

  for (const key of ['delayMs', 'retryAfterSeconds', 'idsPerRequest', 'recheckAfterDays', 'minRechecksPerRun']) {
    requirePositiveNumber(config.appStore[key], `appStore.${key}`);
  }

  requirePositiveNumber(config.hostBackoff.maxWaitMinutes, 'hostBackoff.maxWaitMinutes');
  requirePositiveNumber(config.hostBackoff.giveUpAfterMinutes, 'hostBackoff.giveUpAfterMinutes');
  requirePositiveNumber(config.hostBackoff.unreachableAfterTries, 'hostBackoff.unreachableAfterTries');
  requirePositiveNumber(config.hostBackoff.recheckAfterDays, 'hostBackoff.recheckAfterDays');
  requirePositiveNumber(config.offline.retryEverySeconds, 'offline.retryEverySeconds');
  requirePositiveNumber(config.offline.giveUpAfterMinutes, 'offline.giveUpAfterMinutes');

  if (!isPlainObject(config.passes)) throw new ConfigError('config.passes must be an object');
  for (const [name, pass] of Object.entries(config.passes)) {
    if (!Number.isInteger(pass?.maxPerRun) || pass.maxPerRun < 0) throw new ConfigError(`config.passes.${name}.maxPerRun must be a whole number of 0 or more`);
  }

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

const ENV_FILE = fileURLToPath(new URL('../.env', import.meta.url));
const githubURL = (repo) => `https://github.com/${repo}.git`;
// A GitHub owner and a repository name. A URL or a ".git" suffix would give a remote that does not exist.
const REPOSITORY = /^[A-Za-z0-9][A-Za-z0-9-]*\/(?!\.\.?$)(?!.*\.git$)[A-Za-z0-9._-]+$/i;

/** `name` as the .env file gives it; undefined without the file or the line. */
function fromEnvFile(path, name) {
  let bytes;
  try {
    bytes = readFileSync(path);
  } catch (error) {
    if (error.code === 'ENOENT') return undefined;
    throw new ConfigError(`Could not read ${path} (${error.code}).`);
  }
  // Windows PowerShell 5.1 writes UTF-16 with `>`, and UTF-8 with a BOM with `-Encoding utf8`.
  const text = bytes.toString(bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf16le' : 'utf8');
  return parseEnv(text.replace(/^\uFEFF/, ''))[name];
}

/**
 * The **Backend** the seed commands use: { repo, url, dir? }. Each setting is read from the environment or else the
 * gitignored .env. `repo` is BACKEND_REPO (`owner/name`); it is secret, so it is never in config.json, a log line, a
 * report or an error. `url` turns it into the remote; tests give a local repository instead. `dir` is BACKEND_DIR, the
 * user's own clone of the Backend, as an absolute path (a relative one starts at the folder of .env).
 */
export function loadBackend({ env = process.env, envFile = ENV_FILE, url = githubURL } = {}) {
  const setting = (name) => (env[name]?.trim() || fromEnvFile(envFile, name)?.trim()) ?? '';
  const repo = setting('BACKEND_REPO');
  if (repo === '') {
    throw new ConfigError('BACKEND_REPO is not set. Set it to the Backend repository\'s owner/name, in the environment or in a .env file in the repository folder (see README "Running the seed"). Only "seed --no-download" works without it.');
  }
  if (!REPOSITORY.test(repo)) {
    throw new ConfigError('BACKEND_REPO must be owner/name: no URL and no ".git". Its value is not shown here; correct it in the environment or in .env.');
  }
  const dir = setting('BACKEND_DIR');
  return { repo, url: url(repo), ...(dir && { dir: resolve(dirname(envFile), dir) }) };
}

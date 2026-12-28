#!/usr/bin/env node
// Entry point for `npm run build`, `npm run seed` and `npm run seed:upload`.
import { pathToFileURL, fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { writeFileSync, readFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { loadConfig, loadBackend } from './config.js';
import { runBuild, runSeed, progressLine } from './pipeline.js';
import { loadFeeds } from './feeds.js';
import { loadSources } from './sources.js';
import { renderSeedReport } from './site.js';
import { seedUpload, seedDownload, mergeBackendState, checkBackendDir } from './seed-upload.js';
import { runTokenCheck } from './token-log.js';
import { pushState, commitIdentity } from './backend.js';
import { parsePart, partName, partFlag, PartError } from './seed-part.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Where a seed command keeps its files under `root`, and the Backend it uses. `backend()` gives what the functions of
 * seed-upload.js take: the Backend, its clone and git's environment. It stops the command here, before any git call,
 * when BACKEND_REPO is missing or malformed, and before any network call when BACKEND_DIR cannot be used.
 */
function seedPlaces({ root, env, backendURL }) {
  const cache = join(root, '.cache');
  return {
    cache,
    stateDir: join(cache, '_state'),
    backend: () => {
      const backend = loadBackend({ env, envFile: join(root, '.env'), ...(backendURL && { url: backendURL }) });
      if (!backend.dir) return { backend, backendDir: join(cache, 'backend'), env };
      checkBackendDir({ backend, backendDir: backend.dir, env });
      // A clone of the user's own has its own git config, so commits there are given this repository folder's identity.
      return { backend, backendDir: backend.dir, env: { ...env, ...commitIdentity({ dir: root, env }) } };
    },
  };
}

export const HELP = `ipa-sources: split Alan's Gigantic Repo into one source per Source

Usage: node src/cli.js <command> [options]

Commands:
  build         Fetch the Aggregate Repo, inspect new IPAs (up to the per-run limit)
                and write every Source File, index.html and index.json.
  seed          Inspect every IPA with no per-run limit. Resumable: run it again after
                any interruption and it continues. It first merges the Backend's IPA facts
                into .cache/_state/, so it reads again only what the Backend does not know,
                or knows at an older facts version.
  seed-upload   Merge the seed results into the Backend and push it.
  token-check   Read the current fastsign.dev token, compare it with the last one in the log and append
                a line when it changed (used by the hourly token-monitor workflow).
  seed-download Merge the Backend's state into .cache/_state/, to continue a seed on
                another computer. "seed" does this by itself; this command only merges.
  state-push    Commit and push the state files of a state folder that is a git clone.

build options:
  --out <dir>             Publish work folder (default: publish)
  --state <dir>           Folder for the facts store, Variant registry and other state (default: <out>/_state)
  --budget <n>            Most IPAs to read this run (default: config ipaReads.maxPerRun)
  --aggregate <file>      Use a saved repo.json instead of downloading it
  --save-aggregate <file> Save the downloaded repo.json here (for the run artifact)
  --report <file>         Write the run report (Markdown) here
  --recheck-hosts         Try hosts marked unreachable now instead of waiting a week

seed options:
  --state <dir>           Folder for the facts store and other state (default: .cache/_state)
  --aggregate <file>      Use a saved repo.json instead of downloading it
  --recheck-hosts         Try hosts marked unreachable now (e.g. on another network or a VPN)
  --no-download           Do not merge the Backend first (seed from the local store alone; no git
                          call). For a clean re-read, also delete .cache/_state/ipa-facts/
  --part <i/n>            Split the seed over n computers (2 to 16): read only part i's IPAs and
                          pass keys. Give seed-upload the same --part (README "Splitting the seed")

The seed writes its report to .cache/seed-report.md. seed-upload and seed-download use .cache/_state/.

seed, seed-upload and seed-download need BACKEND_REPO, the Backend repository's owner/name, in the
environment or in a .env file in the repository folder. They keep a clone of it in .cache/backend and
use your own git login. To use a clone you made yourself instead (for SSH), set BACKEND_DIR the same
way to its path, such as ../backend-clone (relative to the repository folder). Its origin is used as
it is. Keep that clone for the seed only: it is set to what the Backend holds.

seed-upload options:
  --force                 Upload even though some IPAs were never attempted
  --part <i/n>            The seed's part: only that part's IPAs must have been attempted

state-push options:
  --state <dir>           The state folder, a git clone (required)
  --message <text>        Commit message (default: Update state)

token-check options:
  --log-dir <dir>         Folder holding token-log.jsonl (required)

Ctrl+C once: finish the reads in progress, save and stop. Twice: stop at once.

  -h, --help    Show this help.
`;

/** The feeds of `root`'s feeds.json; none without the file. */
async function readFeeds(root, config, sourcesFile) {
  const path = join(root, 'feeds.json');
  if (!existsSync(path)) return [];
  return loadFeeds(path, { sources: loadSources(sourcesFile ?? JSON.parse(readFileSync(join(root, 'sources.json'), 'utf8'))), aggregateURL: config.aggregateURL });
}

/** First Ctrl+C asks for a graceful stop; a second one aborts at once. */
function interruptHandling(err) {
  const graceful = new AbortController();
  const hard = new AbortController();
  const onSignal = () => {
    if (!graceful.signal.aborted) {
      err('\nStopping: finishing the reads in progress. Press Ctrl+C again to stop at once.');
      graceful.abort();
    } else {
      hard.abort();
      process.exit(130);
    }
  };
  process.on('SIGINT', onSignal);
  process.on('SIGTERM', onSignal);
  return { graceful: graceful.signal, hard: hard.signal, dispose: () => { process.off('SIGINT', onSignal); process.off('SIGTERM', onSignal); } };
}

function progressPrinter(err) {
  const tty = process.stderr.isTTY;
  let last = 0;
  return {
    onProgress: (p) => {
      const now = Date.now();
      if (tty) process.stderr.write(`\r${progressLine(p)}\x1b[K`);
      else if (now - last > 30_000 || p.done === p.total) { last = now; err(progressLine(p)); }
    },
    log: (message) => { if (tty) process.stderr.write('\r\x1b[K'); err(message); },
    end: () => { if (tty) process.stderr.write('\n'); },
  };
}

/**
 * Without the "--" after "npm run …", npm takes --part as its own setting: the script gets no --part, and a seed would
 * read every IPA. npm says so in the environment. Call it before parseArgs, which would only see a stray "1/2".
 */
function checkNpmKeptPart(args, env, command) {
  if (env.npm_config_part === undefined || args.some((arg) => arg === '--part' || arg.startsWith('--part='))) return;
  throw new PartError(`npm kept --part for itself, so nothing was done. Run "node src/cli.js ${command} --part i/n" instead.`);
}

function stoppedMessage(summary) {
  if (summary.stoppedReason === 'offline') return 'Stopped: no internet. Run the same command to resume.';
  if (summary.stoppedReason === 'interrupted') return 'Stopped. Progress is saved; run the same command to resume.';
  return null;
}

const COMMANDS = {
  async build(args, { out, err, fetch, root }) {
    const { values } = parseArgs({ args, options: {
      out: { type: 'string', default: 'publish' },
      state: { type: 'string' },
      budget: { type: 'string' },
      aggregate: { type: 'string' },
      'save-aggregate': { type: 'string' },
      report: { type: 'string' },
      'recheck-hosts': { type: 'boolean', default: false },
    } });
    const config = await loadConfig();
    const budget = values.budget === undefined ? config.ipaReads.maxPerRun : Number(values.budget);
    if (!Number.isInteger(budget) || budget < 0) throw new Error('--budget must be a whole number.');
    const readList = (name) => JSON.parse(readFileSync(join(root, name), 'utf8'));
    const sourcesFile = readList('sources.json');
    const trustFile = readList('trust.json');
    const variantOverrides = existsSync(join(root, 'variant-overrides.json')) ? readList('variant-overrides.json') : [];
    const feeds = await readFeeds(root, config, sourcesFile);
    const signals = interruptHandling(err);
    const printer = progressPrinter(err);
    try {
      const result = await runBuild({
        config, out: resolve(values.out), stateDir: values.state ? resolve(values.state) : undefined, fetch, sourcesFile, trustFile, variantOverrides, feeds, aggregateFile: values.aggregate, budget, deployDir: join(ROOT, 'deploy'),
        saveAggregate: values['save-aggregate'], recheckHosts: values['recheck-hosts'], stopSignal: signals.graceful, hardSignal: signals.hard,
        log: printer.log, onProgress: printer.onProgress,
      });
      printer.end();
      if (result.interrupted) {
        err(stoppedMessage(result.inspection));
        return 130;
      }
      if (values.report) writeFileSync(values.report, result.report);
      const message = stoppedMessage(result.run.inspection);
      if (message) err(message);
      out(`Wrote ${result.index.sources.length} Source Files to ${values.out}/ (${result.run.inspection.ok} IPAs read this run).`);
      return 0;
    } finally {
      signals.dispose();
    }
  },

  async seed(args, { out, err, fetch, download, clock, ...io }) {
    checkNpmKeptPart(args, io.env, 'seed');
    const { values } = parseArgs({ args, options: { state: { type: 'string' }, aggregate: { type: 'string' }, 'recheck-hosts': { type: 'boolean', default: false }, 'no-download': { type: 'boolean', default: false }, part: { type: 'string' } } });
    // Checked before anything else: a wrong value stops the command before any network or git call.
    const part = values.part === undefined ? undefined : parsePart(values.part);
    const config = await loadConfig();
    const feeds = await readFeeds(io.root, config);
    const places = seedPlaces(io);
    const stateDir = values.state ? resolve(values.state) : places.stateDir;
    if (!values['no-download']) {
      mergeBackendState({ ...places.backend(), stateDir, log: (m) => err(m), ...(download && { download }) });
    }
    mkdirSync(places.cache, { recursive: true });
    const signals = interruptHandling(err);
    const printer = progressPrinter(err);
    try {
      const summary = await runSeed({
        config, stateDir, fetch, feeds, aggregateFile: values.aggregate,
        saveAggregate: values.aggregate ? undefined : join(places.cache, 'repo.json'), recheckHosts: values['recheck-hosts'], part, clock,
        stopSignal: signals.graceful, hardSignal: signals.hard, log: printer.log, onProgress: printer.onProgress,
      });
      printer.end();
      out(`Read ${summary.done} IPAs this run${part ? ` (${partName(part)})` : ''}: ${summary.ok} ok, ${summary.failed} failed (retried later), ${summary.unreadable} unreadable.`);
      if (summary.skippedHosts.length) out(`Skipped hosts: ${summary.skippedHosts.map((h) => `${h.host} (${h.notRead} left)`).join(', ')}. Run seed again later to read them.`);
      if (summary.unreachableHosts.length) out(`Unreachable hosts: ${summary.unreachableHosts.map((h) => `${h.host} (${h.notRead} left, next check ${String(h.nextCheckAt).slice(0, 10)})`).join(', ')}. On another network, add --recheck-hosts.`);
      const t = summary.totals;
      out(`${part ? `IPAs of ${partName(part)}` : 'All IPAs'}: ${t.ok} ok (${t.damaged.length} damaged zips, ${t.unchecked.length} unchecked), ${t.failed} failed, ${t.unreadable} unreadable, ${t.neverTried} never tried.`);
      const reportPath = join(places.cache, 'seed-report.md');
      writeFileSync(reportPath, renderSeedReport(summary, { generatedAt: new Date().toISOString() }));
      out(`Report: ${reportPath}`);
      const message = stoppedMessage(summary);
      if (message) {
        err(message);
        return summary.stoppedReason === 'interrupted' ? 130 : 1;
      }
      out(`Done. When nothing is left, run "npm run seed:upload${part ? ` -- ${partFlag(part)}` : ''}".`);
      return 0;
    } finally {
      signals.dispose();
    }
  },

  async 'token-check'(args, { out, fetch, now }) {
    const { values } = parseArgs({ args, options: { 'log-dir': { type: 'string' } } });
    if (!values['log-dir']) throw new Error('--log-dir is required.');
    const config = await loadConfig();
    const { summary } = await runTokenCheck({
      logDir: resolve(values['log-dir']), fetch, url: config.aggregateURL, userAgent: config.ipaReads.userAgent, now: now(),
    });
    out(summary);
    return 0;
  },

  async 'state-push'(args, { out, err }) {
    const { values } = parseArgs({ args, options: { state: { type: 'string' }, message: { type: 'string', default: 'Update state' } } });
    if (!values.state) throw new Error('--state is required.');
    const { pushed } = pushState({ dir: values.state, message: values.message, log: (m) => err(m) });
    out(pushed ? 'State pushed.' : 'Nothing to push.');
    return 0;
  },

  async 'seed-download'(args, { out, err, ...io }) {
    parseArgs({ args, options: {} });
    const places = seedPlaces(io);
    const { downloaded, records } = seedDownload({ ...places.backend(), stateDir: places.stateDir, log: (m) => err(m) });
    out(downloaded ? `Local seed results now hold ${records} IPAs.` : 'The Backend has no IPA records yet.');
    return 0;
  },

  async 'seed-upload'(args, { out, err, ...io }) {
    checkNpmKeptPart(args, io.env, 'seed-upload');
    const { values } = parseArgs({ args, options: { force: { type: 'boolean', default: false }, part: { type: 'string' } } });
    const part = values.part === undefined ? undefined : parsePart(values.part);
    const { excludedOrigins } = await loadConfig();
    const places = seedPlaces(io);
    const { records, pushed } = seedUpload({
      ...places.backend(), stateDir: places.stateDir,
      excludedOrigins, aggregateFile: join(places.cache, 'repo.json'), force: values.force, part, log: (m) => err(m),
    });
    out(pushed ? `Uploaded: the Backend now holds ${records} IPA records.` : `Nothing to push: the Backend already has these facts (${records} IPA records).`);
    return 0;
  },
};

/**
 * Runs the CLI and returns the exit code. Tests also give `root`: the folder holding sources.json, trust.json and
 * variant-overrides.json for `build`, and .cache/ and .env for the seed commands. They give the seed commands `env`,
 * `backendURL` (BACKEND_REPO → a local repository), `download` (in place of the merge) and `clock` too.
 */
export async function main(argv, { out = console.log, err = console.error, fetch = globalThis.fetch, now = Date.now, env = process.env, root = ROOT, backendURL, download, clock } = {}) {
  const [command, ...rest] = argv;
  if (!command || command === '-h' || command === '--help' || rest.includes('--help')) {
    out(HELP);
    return command ? 0 : 1;
  }
  const run = COMMANDS[command];
  if (!run) {
    err(`Unknown command "${command}".\n`);
    err(HELP);
    return 1;
  }
  try {
    return await run(rest, { out, err, fetch, now, env, root, backendURL, download, clock });
  } catch (error) {
    err(`Error: ${error.message}`);
    return 1;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2));
}

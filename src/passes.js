// The passes over distinct things many IPAs share (spec "IPA inspection", *Passes*): each thing is read once per key,
// not once per IPA. This runner owns the store, the choice of keys, the budget, retries and politeness.
//
// A pass is:
//
//   {
//     name: 'tweakFiles',           // its budget is config.passes.<name>.maxPerRun
//     store: 'tweak-files.jsonl',   // in the state folder, .jsonl or .json; listed with passStoreRows (state-files.js)
//     keys(builds, { config }) {…}, // builds: [{ url, facts }], every published IPA read ok, newest first. Returns one
//                                   // item { key, url, … } for every place a key can be read from, best first
//     stale?(record, item) {…},     // true when an `ok` record must be read again; `item` is the key's first one
//     async read(item, helpers) {…} // the record's data, a plain object
//     tidy?(records, { stateDir }) {…} // called before the store is written: may delete records, and files none names
//   }
//
// `helpers`: `readFile(path, options)` reads a file by its path inside the app folder, with the options and errors of
// `readZipEntry`; `ipa` is the opened IPA and `appFolder` its `Payload/<name>.app/`; `stateDir` is the state folder;
// `previous` is the key's record so far, if it has one.
// Throwing fails the key, which is retried later. A HostTroubleError must not be caught: it backs the host off.
import { join } from 'node:path';
import { STATUS } from './facts-store.js';
import { openPassStore } from './pass-store.js';
import { runByHost, retryState, failureRecord } from './inspector.js';
import { createHostRules, realClock, hostKey, unreachableHosts } from './polite-fetch.js';
import { HostTroubleError, FileError } from './ipa-reader.js';
import { describeFileList } from './ipa-contents.js';
import { shownName } from './zip.js';
import { inPart } from './seed-part.js';

/** How many places are remembered per key, to try the next one when a read fails. */
const MAX_PLACES = 8;

/**
 * Chooses a pass's work: keys with no record first (in the order given), then due retries, then stale records, then
 * due weekly rechecks, up to `budget`. A key is read from one of its places, the next one after each failure; places
 * on `skipHosts` are left out, and a key with no other is `held`. Keys of one IPA come together.
 * With `part` (a split seed) only the keys of that part are looked at and counted.
 */
function selectKeys(pass, builds, records, { config, now, budget, recheckAfterDays, skipHosts, part }) {
  const seen = new Map(); // key → { list, tries, places: Map url → item }, or null when there is nothing to read
  let waiting = 0;
  for (const item of pass.keys(builds, { config })) {
    if (!inPart(item.key, part)) continue;
    let entry = seen.get(item.key);
    if (entry === undefined) {
      const record = records.get(item.key);
      let state = record ? retryState(record, now, recheckAfterDays) : 'fresh';
      if (state === 'done' && pass.stale?.(record, item)) state = Date.parse(record.nextTryAt ?? '') > now ? 'waiting' : 'stale';
      if (state === 'waiting' || state === 'waitingRecheck') waiting += 1;
      const list = ['fresh', 'due', 'stale', 'recheck'].includes(state) ? state : null;
      entry = list && { list, tries: record?.tries ?? 0, places: new Map() };
      seen.set(item.key, entry);
    }
    if (entry && entry.places.size < MAX_PLACES && !skipHosts.has(hostKey(item.url))) entry.places.set(item.url, item);
  }

  const lists = { fresh: [], due: [], stale: [], recheck: [] };
  let held = 0;
  for (const [key, entry] of seen) {
    if (!entry) continue;
    const places = [...entry.places.values()];
    if (!places.length) {
      held += 1;
      continue;
    }
    const item = places[entry.tries % places.length];
    lists[entry.list].push({ key, url: item.url, item });
  }
  const all = [...lists.fresh, ...lists.due, ...lists.stale, ...lists.recheck];
  const byURL = new Map();
  for (const job of all.slice(0, budget)) {
    if (!byURL.has(job.url)) byURL.set(job.url, []);
    byURL.get(job.url).push(job);
  }
  return { work: [...byURL.values()].flat(), keys: seen.size, waiting, held, overBudget: Math.max(0, all.length - budget) };
}

async function openIpa(readIpa, url) {
  const ipa = await readIpa.open(url);
  try {
    return { ipa, appFolder: describeFileList(ipa.entries).appFolder };
  } catch (error) {
    throw new FileError(error.message);
  }
}

function helpersFor({ ipa, appFolder }, stateDir) {
  return {
    ipa,
    appFolder,
    stateDir,
    async readFile(path, options) {
      const wanted = `${appFolder}${path}`;
      const entry = ipa.entries.find((candidate) => candidate.name.replaceAll('\\', '/') === wanted);
      if (!entry) throw new FileError(`${shownName(path)} is not in the zip.`);
      return ipa.readZipEntry(entry.name, options);
    },
  };
}

async function runPass(pass, { builds, stateDir, config, readIpa, budget, rules, clock, stopSignal, onProgress, part }) {
  const { maxTries, recheckAfterDays } = config.ipaReads;
  const store = openPassStore(join(stateDir, pass.store));
  try {
    const startedAt = clock.now();
    const skipHosts = new Set(unreachableHosts(rules.hostState, startedAt).keys());
    const { work, keys, waiting, held, overBudget } = selectKeys(pass, builds, store.records, { config, now: startedAt, budget, recheckAfterDays, skipHosts, part });
    const summary = { name: pass.name, keys, total: work.length, done: 0, ok: 0, failed: 0, unreadable: 0, waiting, held, overBudget, notAttempted: 0, skippedHosts: [], unreachableHosts: [], stoppedReason: null };
    if (!work.length) return summary;

    // One IPA is opened once for all its keys, and forgotten after its last one.
    const opened = new Map(); // url → Promise of { ipa, appFolder }
    const left = new Map();
    for (const { url } of work) left.set(url, (left.get(url) ?? 0) + 1);
    const release = (url) => {
      summary.done += 1;
      left.set(url, left.get(url) - 1);
      if (!left.get(url)) opened.delete(url);
    };

    const read = async ({ url, item }) => {
      let shared = opened.get(url);
      if (!shared) opened.set(url, (shared = openIpa(readIpa, url)));
      let context;
      try {
        context = await shared;
      } catch (error) {
        // A host in trouble is asked again; a broken file fails every key of the IPA without another request.
        if (error instanceof HostTroubleError && opened.get(url) === shared) opened.delete(url);
        throw error;
      }
      return pass.read(item, { ...helpersFor(context, stateDir), previous: store.records.get(item.key) });
    };

    const done = ({ key, url }, data) => {
      const own = { key, status: STATUS.OK, checkedAt: new Date(clock.now()).toISOString() };
      store.append({ ...own, ...data, ...own });
      summary.ok += 1;
      release(url);
    };

    const failed = ({ key, url }, reason) => {
      const previous = store.records.get(key);
      const stale = previous?.status === STATUS.OK;
      const attempt = failureRecord(url, reason, stale ? { status: STATUS.FAILED, tries: previous.tries } : previous, { now: clock.now(), maxTries, recheckAfterDays });
      // A failure never replaces data that exists: a stale record keeps it, and only its next try is put off.
      if (stale) store.append({ ...previous, tries: attempt.tries, nextTryAt: attempt.nextTryAt });
      else store.append({ key, ...attempt, checkedAt: attempt.lastTriedAt });
      summary[stale ? STATUS.FAILED : attempt.status] += 1;
      release(url);
    };

    const progress = (pausedHosts) => {
      const eta = summary.done > 0 ? Math.round(((clock.now() - startedAt) / summary.done) * (summary.total - summary.done)) : null;
      onProgress({ label: pass.name, done: summary.done, total: summary.total, ok: summary.ok, failed: summary.failed + summary.unreadable, pausedHosts, etaMs: eta });
    };

    const run = await runByHost(work, { urlOf: (job) => job.url, read, done, failed, rules, clock, stopSignal, onProgress: progress });
    return { ...summary, ...run, notAttempted: summary.total - summary.done };
  } finally {
    pass.tidy?.(store.records, { stateDir });
    store.compact();
  }
}

/**
 * Runs the passes one after another, after the IPA reads. Options:
 * - builds: [{ url, facts }] as `keys` gets them; stateDir; config: validated config
 * - readIpa: from createIpaReader
 * - unlimited: no budget (the seed run); otherwise each pass reads at most config.passes.<name>.maxPerRun keys
 * - rules: from createHostRules, to share the hosts' pauses with the IPA reads; without it, hostState and
 *   checkInternet make new ones
 * - clock, stopSignal, log(message), onProgress(progress)
 * - part: { index, count } of a split seed: read only the keys of that part (src/seed-part.js). `builds` stays whole
 * Returns { passes: [a summary each], stoppedReason }. No pass starts after one stopped early.
 */
export async function runPasses(passes, { builds, stateDir, config, readIpa, unlimited = false, hostState, checkInternet, clock = realClock, stopSignal, log = () => {}, onProgress = () => {}, part, rules = createHostRules({ config, hostState, clock, checkInternet, log }) }) {
  const budgets = passes.map(({ name }) => {
    const max = config.passes[name]?.maxPerRun;
    if (max === undefined) throw new Error(`config.passes.${name}.maxPerRun is missing.`);
    return unlimited ? Infinity : max;
  });
  const result = { passes: [], stoppedReason: null };
  for (const [index, pass] of passes.entries()) {
    if (stopSignal?.aborted) result.stoppedReason = 'interrupted';
    if (result.stoppedReason) break;
    const summary = await runPass(pass, { builds, stateDir, config, readIpa, budget: budgets[index], rules, clock, stopSignal, onProgress, part });
    result.passes.push(summary);
    result.stoppedReason = summary.stoppedReason;
  }
  return result;
}

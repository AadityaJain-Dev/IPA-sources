// Inspects many IPAs politely: per-host queues, a per-run budget, retries spaced over days, weekly rechecks,
// upgrades to a newer Facts version, and a graceful stop (spec "Budget and politeness", "Failure handling").
// The rules for each host (concurrency, delay, backoff, unreachable, offline) are in polite-fetch.js.
import { STATUS, FACTS_VERSION, factsVersionOf } from './facts-store.js';
import { HostTroubleError, FileError } from './ipa-reader.js';
import { createHostRules, realClock, hostKey, unreachableHosts } from './polite-fetch.js';
import { inPart } from './seed-part.js';

export { realClock, hostKey, unreachableHosts };

const DAY = 24 * 60 * 60_000;

/** How many of the URLs are on each host, most first. */
function countByHost(urls) {
  const counts = new Map();
  for (const url of urls) counts.set(hostKey(url), (counts.get(hostKey(url)) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([host, count]) => ({ host, count }));
}

/** When an `unreadable` record is due for its weekly recheck (records from before rechecks: a week after the last try). */
function recheckAt(record, recheckAfterDays) {
  return Date.parse(record.nextTryAt ?? '') || (Date.parse(record.lastTriedAt ?? '') || 0) + recheckAfterDays * DAY;
}

/**
 * When a stored record is read again: 'due' or 'waiting' for a failed one, 'recheck' or 'waitingRecheck' for an
 * unreadable one, else 'done'.
 */
export function retryState(record, now, recheckAfterDays) {
  if (record.status === STATUS.FAILED) return !record.nextTryAt || Date.parse(record.nextTryAt) <= now ? 'due' : 'waiting';
  if (record.status === STATUS.UNREADABLE) return recheckAt(record, recheckAfterDays) <= now ? 'recheck' : 'waitingRecheck';
  return 'done';
}

/**
 * Chooses what to read this run: never-tried URLs first (in the given order), then failed ones whose
 * retry is due, then (with `upgrade`, the seed run) `ok` ones below `factsVersion`, then `unreadable` ones
 * due for their weekly recheck. Other `ok` URLs are skipped, which is what makes a re-run resume.
 * URLs on `skipHosts` (unreachable hosts) are held back and counted per host.
 * With `part` (a split seed) only the URLs of that part are looked at and counted.
 */
export function selectWork(urls, facts, { now, budget = Infinity, recheckAfterDays = 7, skipHosts = new Set(), upgrade = false, factsVersion = FACTS_VERSION, part }) {
  const fresh = [];
  const due = [];
  const upgrades = [];
  const own = [...new Set(urls)].filter((url) => inPart(url, part));
  const urlCount = own.length;
  const rechecks = [];
  let waiting = 0;
  let waitingRechecks = 0;
  const held = new Map();
  for (const url of own) {
    const record = facts.get(url);
    let list = null;
    if (!record) list = fresh;
    else {
      const state = retryState(record, now, recheckAfterDays);
      if (state === 'due') list = due;
      else if (state === 'waiting') waiting += 1;
      else if (state === 'recheck') list = rechecks;
      else if (state === 'waitingRecheck') waitingRechecks += 1;
      else if (upgrade && factsVersionOf(record) < factsVersion) list = upgrades;
    }
    if (!list) continue;
    const host = hostKey(url);
    if (skipHosts.has(host)) held.set(host, (held.get(host) ?? 0) + 1);
    else list.push(url);
  }
  const all = [...fresh, ...due, ...upgrades, ...rechecks];
  return {
    work: all.slice(0, budget),
    urlCount,
    neverTried: fresh.length,
    neverTriedByHost: countByHost(fresh),
    dueRetries: due.length,
    waitingRetries: waiting,
    upgrades: upgrades.length,
    dueRechecks: rechecks.length,
    waitingRechecks,
    heldByHost: held,
    overBudget: Math.max(0, all.length - budget),
  };
}

/**
 * The record to store after a file failed: retried after 1, 2, 4… days; after maxTries it is
 * `unreadable` and rechecked every recheckAfterDays days (a failed recheck stays `unreadable`).
 */
export function failureRecord(url, reason, previous, { now, maxTries, recheckAfterDays = 7 }) {
  const tries = (previous && previous.status !== STATUS.OK ? previous.tries ?? 0 : 0) + 1;
  const lastTriedAt = new Date(now).toISOString();
  if (tries >= maxTries) return { url, status: STATUS.UNREADABLE, reason, tries, lastTriedAt, nextTryAt: new Date(now + DAY * recheckAfterDays).toISOString() };
  return { url, status: STATUS.FAILED, reason, tries, lastTriedAt, nextTryAt: new Date(now + DAY * 2 ** (tries - 1)).toISOString() };
}

/**
 * Does `read(job)` for every job, each host asked by its own rules (createHostRules): a queue per host, its
 * concurrency and delay, backoff, unreachable hosts, the offline stop and a graceful stop. IPA inspection and the
 * passes share it. A HostTroubleError puts the job back; `done(job, result)` and `failed(job, reason)` report the
 * rest. `onProgress(pausedHosts)` is called first and after each job. Returns { stoppedReason, skippedHosts,
 * unreachableHosts (marked by this run) }, each host with the jobs left on it (notRead).
 */
export async function runByHost(jobs, { urlOf = (job) => job, read, done, failed, rules, clock = realClock, stopSignal, onProgress = () => {} }) {
  const skippedHosts = [];
  const unreachableHosts = [];
  let stoppedReason = null;
  const wake = new AbortController();
  const sleepSignal = stopSignal ? AbortSignal.any([stopSignal, wake.signal]) : wake.signal;
  const stop = (reason) => {
    stoppedReason ??= reason;
    wake.abort();
  };
  const stopping = () => {
    if (stopSignal?.aborted) stop('interrupted');
    return stoppedReason !== null;
  };

  const hosts = new Map();
  for (const job of jobs) {
    const key = hostKey(urlOf(job));
    if (!hosts.has(key)) hosts.set(key, { key, queue: [], state: rules.host(key) });
    hosts.get(key).queue.push(job);
  }
  // With shared rules, a host may already be given up on.
  for (const { key, queue, state } of hosts.values()) {
    if (state.skipped) skippedHosts.push({ host: key, reason: state.skipReason, notRead: queue.length });
  }
  const activeHostCount = () => [...hosts.values()].filter((h) => !h.state.skipped && (h.queue.length > 0 || h.state.inFlight > 0)).length;
  const progress = () => {
    const now = clock.now();
    onProgress([...hosts.values()].filter((h) => !h.state.skipped && h.state.pausedUntil > now).map((h) => h.key));
  };

  async function worker(host) {
    const { state } = host;
    for (;;) {
      if (stopping() || state.skipped) return;
      const wait = rules.waitMs(state);
      if (wait > 0) {
        await clock.sleep(wait, sleepSignal);
        continue;
      }
      if (host.queue.length === 0) return;
      const job = host.queue.shift();
      const requestStartedAt = rules.start(state);
      try {
        const result = await read(job);
        rules.succeeded(state);
        done(job, result);
        progress();
      } catch (error) {
        if (error instanceof HostTroubleError) {
          host.queue.unshift(job);
          const onGiveUp = () => skippedHosts.push({ host: host.key, reason: error.message, notRead: host.queue.length });
          if (error.status !== null) rules.answered(state);
          else {
            const onUnreachable = (record) => unreachableHosts.push({ host: host.key, notRead: 0, ...record, markedThisRun: true });
            if (await rules.unreachable(state, error, requestStartedAt, { onUnreachable, onGiveUp })) continue;
            rules.noAnswer(state, activeHostCount());
          }
          rules.backOff(state, error, requestStartedAt, { onOffline: () => stop('offline'), onGiveUp });
        } else if (stopSignal?.aborted && error?.name === 'AbortError') {
          host.queue.unshift(job);
        } else {
          rules.answered(state);
          failed(job, error instanceof FileError ? error.message : `Unexpected error: ${error?.message ?? error}`);
          progress();
        }
      } finally {
        rules.end(state);
      }
    }
  }

  progress();
  const workers = [];
  for (const host of hosts.values()) {
    for (let i = 0; i < host.state.concurrency; i += 1) workers.push(worker(host));
  }
  await Promise.all(workers);
  stopping();
  for (const entry of [...unreachableHosts, ...skippedHosts]) entry.notRead = hosts.get(entry.host).queue.length;
  return { stoppedReason, skippedHosts, unreachableHosts };
}

/**
 * Reads the given URLs. Options:
 * - store: from openFactsStore; readIpa: from createIpaReader; config: validated config
 * - budget: most IPAs to attempt (default config.ipaReads.maxPerRun; Infinity for the seed run)
 * - stopSignal: abort to stop gracefully (finish in-flight reads, start nothing new)
 * - upgrade: also read `ok` records below factsVersion again (the seed run only)
 * - factsVersion: the Facts version new records get (default FACTS_VERSION)
 * - part: { index, count } of a split seed: read only the URLs of that part (src/seed-part.js)
 * - hostState: Map host → { reason, since, nextCheckAt } of unreachable hosts; updated in place, the caller saves it
 * - checkInternet(): resolves true when the internet works (asked before a host is marked unreachable)
 * - clock: { now, sleep(ms, signal) }; onProgress(progress); log(message)
 * - rules: from createHostRules, to share the hosts' pauses with another fetcher on the same clock; its own
 *   hostState, checkInternet and log then count, not the ones above
 */
export async function inspect(urls, { store, readIpa, config, budget = config.ipaReads.maxPerRun, stopSignal, upgrade = false, factsVersion = FACTS_VERSION, part, hostState = new Map(), checkInternet = async () => false, clock = realClock, onProgress = () => {}, log = () => {}, rules = createHostRules({ config, hostState, clock, checkInternet, log }) }) {
  const { ipaReads } = config;
  const startedAt = clock.now();
  const stillUnreachable = unreachableHosts(rules.hostState, startedAt);
  const selection = selectWork(urls, store.facts, { now: startedAt, budget, recheckAfterDays: ipaReads.recheckAfterDays, skipHosts: new Set(stillUnreachable.keys()), upgrade, factsVersion, part });
  const summary = {
    ...selection,
    total: selection.work.length,
    done: 0,
    ok: 0,
    failed: 0,
    unreadable: 0,
    failures: [],
    failedUpgrades: [],
    skippedHosts: [],
    unreachableHosts: [...selection.heldByHost].map(([host, notRead]) => ({ host, notRead, ...stillUnreachable.get(host), markedThisRun: false })),
    stoppedReason: null,
  };
  delete summary.work;
  delete summary.heldByHost;

  const progress = (pausedHosts) => {
    const elapsed = clock.now() - startedAt;
    const remaining = summary.total - summary.done;
    onProgress({
      done: summary.done,
      total: summary.total,
      ok: summary.ok,
      failed: summary.failed + summary.unreadable,
      pausedHosts,
      etaMs: summary.done > 0 ? Math.round((elapsed / summary.done) * remaining) : null,
    });
  };

  const save = (url, record) => {
    store.append({ ...record, factsVersion });
    summary.done += 1;
    if (record.status === STATUS.OK) summary.ok += 1;
    else {
      summary[record.status] += 1;
      summary.failures.push({ url, status: record.status, reason: record.reason, tries: record.tries });
    }
  };

  // A failure never replaces facts that exist: the old record stays, and the next seed tries the upgrade again.
  const keepOld = (url, reason) => {
    summary.done += 1;
    summary.failed += 1;
    summary.failedUpgrades.push({ url, reason });
  };

  const done = (url, facts) => {
    const previous = store.facts.get(url);
    // A read that lost the bundle ID (a damaged or unchecked IPA) knows less than the record it would replace.
    if (previous?.status === STATUS.OK && previous.bundleID && !facts.bundleID) keepOld(url, facts.damaged ?? facts.unchecked);
    else save(url, { url, status: STATUS.OK, checkedAt: new Date(clock.now()).toISOString(), ...facts });
  };

  const failed = (url, reason) => {
    const previous = store.facts.get(url);
    if (previous?.status === STATUS.OK) keepOld(url, reason);
    else save(url, failureRecord(url, reason, previous, { now: clock.now(), maxTries: ipaReads.maxTries, recheckAfterDays: ipaReads.recheckAfterDays }));
  };

  const run = await runByHost(selection.work, { read: readIpa, done, failed, rules, clock, stopSignal, onProgress: progress });
  summary.stoppedReason = run.stoppedReason;
  summary.skippedHosts = run.skippedHosts;
  summary.unreachableHosts.push(...run.unreachableHosts);
  summary.notAttempted = summary.total - summary.done;
  summary.elapsedMs = clock.now() - startedAt;
  return summary;
}

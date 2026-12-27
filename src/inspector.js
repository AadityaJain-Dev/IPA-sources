// Inspects many IPAs politely: per-host queues and concurrency, a per-run budget, per-host backoff,
// an offline stop, retries spaced over days, weekly rechecks, upgrades to a newer Facts version, hosts
// unreachable for a week, and a graceful stop (spec "Budget and politeness", "Failure handling").
import { STATUS, FACTS_VERSION, factsVersionOf } from './facts-store.js';
import { HostTroubleError, FileError } from './ipa-reader.js';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

export const realClock = Object.freeze({
  now: () => Date.now(),
  sleep: (ms, signal) =>
    new Promise((resolve) => {
      if (signal?.aborted) return resolve();
      const timer = setTimeout(done, ms);
      function done() {
        clearTimeout(timer);
        signal?.removeEventListener('abort', done);
        resolve();
      }
      signal?.addEventListener('abort', done, { once: true });
    }),
});

/** The politeness key for a URL: its hostname without `www.`. */
export function hostKey(url) {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return 'invalid';
  }
}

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
 * Chooses what to read this run: never-tried URLs first (in the given order), then failed ones whose
 * retry is due, then (with `upgrade`, the seed run) `ok` ones below `factsVersion`, then `unreadable` ones
 * due for their weekly recheck. Other `ok` URLs are skipped, which is what makes a re-run resume.
 * URLs on `skipHosts` (unreachable hosts) are held back and counted per host.
 */
export function selectWork(urls, facts, { now, budget = Infinity, recheckAfterDays = 7, skipHosts = new Set(), upgrade = false, factsVersion = FACTS_VERSION }) {
  const fresh = [];
  const due = [];
  const upgrades = [];
  const urlCount = new Set(urls).size;
  const rechecks = [];
  let waiting = 0;
  let waitingRechecks = 0;
  const held = new Map();
  for (const url of new Set(urls)) {
    const record = facts.get(url);
    let list = null;
    if (!record) list = fresh;
    else if (record.status === STATUS.FAILED) {
      if (!record.nextTryAt || Date.parse(record.nextTryAt) <= now) list = due;
      else waiting += 1;
    } else if (record.status === STATUS.UNREADABLE) {
      if (recheckAt(record, recheckAfterDays) <= now) list = rechecks;
      else waitingRechecks += 1;
    } else if (upgrade && factsVersionOf(record) < factsVersion) list = upgrades;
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

/** Hosts still unreachable at `now`, from the saved host state (host → { reason, since, nextCheckAt }). */
export function unreachableHosts(hostState, now) {
  return new Map([...hostState].filter(([, record]) => Date.parse(record.nextCheckAt) > now));
}

/**
 * Reads the given URLs. Options:
 * - store: from openFactsStore; readIpa: from createIpaReader; config: validated config
 * - budget: most IPAs to attempt (default config.ipaReads.maxPerRun; Infinity for the seed run)
 * - stopSignal: abort to stop gracefully (finish in-flight reads, start nothing new)
 * - upgrade: also read `ok` records below factsVersion again (the seed run only)
 * - factsVersion: the Facts version new records get (default FACTS_VERSION)
 * - hostState: Map host → { reason, since, nextCheckAt } of unreachable hosts; updated in place, the caller saves it
 * - checkInternet(): resolves true when the internet works (asked before a host is marked unreachable)
 * - clock: { now, sleep(ms, signal) }; onProgress(progress); log(message)
 */
export async function inspect(urls, { store, readIpa, config, budget = config.ipaReads.maxPerRun, stopSignal, upgrade = false, factsVersion = FACTS_VERSION, hostState = new Map(), checkInternet = async () => false, clock = realClock, onProgress = () => {}, log = () => {} }) {
  const { ipaReads, hostBackoff, offline } = config;
  const startedAt = clock.now();
  const stillUnreachable = unreachableHosts(hostState, startedAt);
  const selection = selectWork(urls, store.facts, { now: startedAt, budget, recheckAfterDays: ipaReads.recheckAfterDays, skipHosts: new Set(stillUnreachable.keys()), upgrade, factsVersion });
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

  const wake = new AbortController();
  const sleepSignal = stopSignal ? AbortSignal.any([stopSignal, wake.signal]) : wake.signal;
  const stop = (reason) => {
    if (!summary.stoppedReason) summary.stoppedReason = reason;
    wake.abort();
  };
  const stopping = () => {
    if (stopSignal?.aborted) stop('interrupted');
    return summary.stoppedReason !== null;
  };

  const hosts = new Map();
  for (const url of selection.work) {
    const key = hostKey(url);
    if (!hosts.has(key)) {
      hosts.set(key, {
        key,
        queue: [],
        concurrency: ipaReads.concurrency[key] ?? ipaReads.concurrency.default,
        nextStartAt: 0,
        pausedUntil: 0,
        pausedAt: -Infinity,
        troubleSince: null,
        attempt: 0,
        noAnswerTries: 0,
        lastNoAnswerAt: -Infinity,
        lastAnswerAt: -Infinity,
        checking: null,
        inFlight: 0,
        skipped: false,
      });
    }
    hosts.get(key).queue.push(url);
  }

  // Offline detection: no HTTP answer from any host, several times in a row, across the hosts that have work.
  const network = { streak: 0, streakHosts: new Set(), offlineSince: null };
  const activeHostCount = () => [...hosts.values()].filter((h) => !h.skipped && (h.queue.length > 0 || h.inFlight > 0)).length;
  const gotAnswer = (host) => {
    if (host) {
      host.noAnswerTries = 0;
      host.lastAnswerAt = clock.now();
      if (hostState.delete(host.key)) log(`${host.key} answers again.`);
    }
    network.streak = 0;
    network.streakHosts.clear();
    if (network.offlineSince !== null) {
      log('Back online, continuing.');
      network.offlineSince = null;
    }
  };
  const noAnswer = (host) => {
    network.streak += 1;
    network.streakHosts.add(host.key);
    if (network.offlineSince === null && network.streak >= 3 && network.streakHosts.size >= Math.min(2, activeHostCount())) {
      network.offlineSince = clock.now();
      log(`No host is answering; the internet looks down. Retrying every ${offline.retryEverySeconds} s for up to ${offline.giveUpAfterMinutes} min.`);
    }
  };

  const progress = () => {
    const now = clock.now();
    const elapsed = now - startedAt;
    const remaining = summary.total - summary.done;
    onProgress({
      done: summary.done,
      total: summary.total,
      ok: summary.ok,
      failed: summary.failed + summary.unreadable,
      pausedHosts: [...hosts.values()].filter((h) => !h.skipped && h.pausedUntil > now).map((h) => h.key),
      etaMs: summary.done > 0 ? Math.round((elapsed / summary.done) * remaining) : null,
    });
  };

  const backOff = (host, error, requestStartedAt) => {
    const now = clock.now();
    if (network.offlineSince !== null) {
      host.pausedUntil = now + offline.retryEverySeconds * 1000;
      host.pausedAt = now;
      if (now - network.offlineSince >= offline.giveUpAfterMinutes * MINUTE) stop('offline');
      return;
    }
    // Several parallel requests often fail together: count one escalation per pause.
    if (requestStartedAt < host.pausedAt) return;
    host.troubleSince ??= now;
    if (now - host.troubleSince >= hostBackoff.giveUpAfterMinutes * MINUTE) {
      host.skipped = true;
      summary.skippedHosts.push({ host: host.key, reason: error.message, notRead: host.queue.length });
      log(`Skipping ${host.key} for the rest of this run: still failing after ${hostBackoff.giveUpAfterMinutes} min (${error.message}).`);
      return;
    }
    host.attempt += 1;
    const exponential = Math.min(MINUTE * 2 ** (host.attempt - 1), hostBackoff.maxWaitMinutes * MINUTE);
    const wait = error.retryAfterMs !== null ? Math.min(error.retryAfterMs, hostBackoff.giveUpAfterMinutes * MINUTE) : exponential;
    host.pausedUntil = now + wait;
    host.pausedAt = now;
    log(`Pausing ${host.key} for ${Math.round(wait / 1000)} s (${error.message}).`);
  };

  // A host that gives no answer several times while the internet works is unreachable from here:
  // skip it, and check it again after hostBackoff.recheckAfterDays days.
  const otherHostAnswered = (host) => [...hosts.values()].some((h) => h !== host && clock.now() - h.lastAnswerAt < 5 * MINUTE);
  const unreachable = async (host, error, requestStartedAt) => {
    if (requestStartedAt > host.lastNoAnswerAt) {
      host.noAnswerTries += 1;
      host.lastNoAnswerAt = clock.now();
    }
    if (host.noAnswerTries < hostBackoff.unreachableAfterTries || host.skipped) return host.skipped;
    if (otherHostAnswered(host)) return mark(host, error);
    host.checking ??= Promise.resolve(checkInternet()).catch(() => false).finally(() => { host.checking = null; });
    const online = await host.checking;
    if (online && !host.skipped) mark(host, error);
    return host.skipped;
  };
  const mark = (host, error) => {
    const now = clock.now();
    host.skipped = true;
    const record = { reason: error.message, since: new Date(now).toISOString(), nextCheckAt: new Date(now + hostBackoff.recheckAfterDays * DAY).toISOString() };
    hostState.set(host.key, record);
    summary.unreachableHosts.push({ host: host.key, notRead: 0, ...record, markedThisRun: true });
    // The internet works, so this was not an outage.
    network.streak = 0;
    network.streakHosts.clear();
    network.offlineSince = null;
    log(`${host.key} is unreachable from here (${error.message}); skipping it until ${record.nextCheckAt.slice(0, 10)}.`);
    return true;
  };

  const save = (url, record) => {
    store.append({ ...record, factsVersion });
    summary.done += 1;
    if (record.status === STATUS.OK) summary.ok += 1;
    else {
      summary[record.status] += 1;
      summary.failures.push({ url, status: record.status, reason: record.reason, tries: record.tries });
    }
    progress();
  };

  // A failure never replaces facts that exist: the old record stays, and the next seed tries the upgrade again.
  const keepOld = (url, reason) => {
    summary.done += 1;
    summary.failed += 1;
    summary.failedUpgrades.push({ url, reason });
    progress();
  };

  async function worker(host) {
    for (;;) {
      if (stopping() || host.skipped) return;
      const wait = Math.max(host.pausedUntil, host.nextStartAt) - clock.now();
      if (wait > 0) {
        await clock.sleep(wait, sleepSignal);
        continue;
      }
      const url = host.queue.shift();
      if (url === undefined) return;
      const requestStartedAt = clock.now();
      host.nextStartAt = requestStartedAt + ipaReads.delayMs;
      host.inFlight += 1;
      try {
        const facts = await readIpa(url);
        gotAnswer(host);
        host.troubleSince = null;
        host.attempt = 0;
        const previous = store.facts.get(url);
        // A read that lost the bundle ID (a damaged or unchecked IPA) knows less than the record it would replace.
        if (previous?.status === STATUS.OK && previous.bundleID && !facts.bundleID) keepOld(url, facts.damaged ?? facts.unchecked);
        else save(url, { url, status: STATUS.OK, checkedAt: new Date(clock.now()).toISOString(), ...facts });
      } catch (error) {
        if (error instanceof HostTroubleError) {
          host.queue.unshift(url);
          if (error.status !== null) gotAnswer(host);
          else {
            if (await unreachable(host, error, requestStartedAt)) continue;
            noAnswer(host);
          }
          backOff(host, error, requestStartedAt);
        } else if (stopSignal?.aborted && error?.name === 'AbortError') {
          host.queue.unshift(url);
        } else {
          gotAnswer(host);
          const reason = error instanceof FileError ? error.message : `Unexpected error: ${error?.message ?? error}`;
          const previous = store.facts.get(url);
          if (previous?.status === STATUS.OK) keepOld(url, reason);
          else save(url, failureRecord(url, reason, previous, { now: clock.now(), maxTries: ipaReads.maxTries, recheckAfterDays: ipaReads.recheckAfterDays }));
        }
      } finally {
        host.inFlight -= 1;
      }
    }
  }

  progress();
  const workers = [];
  for (const host of hosts.values()) {
    for (let i = 0; i < host.concurrency; i += 1) workers.push(worker(host));
  }
  await Promise.all(workers);
  stopping();
  for (const entry of summary.unreachableHosts) if (entry.markedThisRun) entry.notRead = hosts.get(entry.host).queue.length;
  for (const entry of summary.skippedHosts) entry.notRead = hosts.get(entry.host).queue.length;
  summary.notAttempted = summary.total - summary.done;
  summary.elapsedMs = clock.now() - startedAt;
  return summary;
}

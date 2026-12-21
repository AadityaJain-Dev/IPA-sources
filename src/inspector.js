// Inspects many IPAs politely: per-host queues and concurrency, a per-run budget, per-host backoff,
// an offline stop, retries spaced over days, and a graceful stop (spec "Budget and politeness", "Failure handling").
import { STATUS } from './facts-store.js';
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

/**
 * Chooses what to read this run: never-tried URLs first (in the given order), then failed ones whose
 * retry is due. URLs already `ok` or `unreadable` are skipped, which is what makes a re-run resume.
 */
export function selectWork(urls, facts, { now, budget = Infinity }) {
  const fresh = [];
  const due = [];
  let waiting = 0;
  for (const url of new Set(urls)) {
    const record = facts.get(url);
    if (!record) fresh.push(url);
    else if (record.status === STATUS.FAILED) {
      if (!record.nextTryAt || Date.parse(record.nextTryAt) <= now) due.push(url);
      else waiting += 1;
    }
  }
  const all = [...fresh, ...due];
  return { work: all.slice(0, budget), neverTried: fresh.length, dueRetries: due.length, waitingRetries: waiting, overBudget: Math.max(0, all.length - budget) };
}

/** The record to store after a file failed: retried after 1, 2, 4… days, `unreadable` after maxTries. */
export function failureRecord(url, reason, previous, { now, maxTries }) {
  const tries = (previous?.status === STATUS.FAILED ? previous.tries ?? 0 : 0) + 1;
  const lastTriedAt = new Date(now).toISOString();
  if (tries >= maxTries) return { url, status: STATUS.UNREADABLE, reason, tries, lastTriedAt };
  return { url, status: STATUS.FAILED, reason, tries, lastTriedAt, nextTryAt: new Date(now + DAY * 2 ** (tries - 1)).toISOString() };
}

/**
 * Reads the given URLs. Options:
 * - store: from openFactsStore; readIpa: from createIpaReader; config: validated config
 * - budget: most IPAs to attempt (default config.ipaReads.maxPerRun; Infinity for the seed run)
 * - stopSignal: abort to stop gracefully (finish in-flight reads, start nothing new)
 * - clock: { now, sleep(ms, signal) }; onProgress(progress); log(message)
 */
export async function inspect(urls, { store, readIpa, config, budget = config.ipaReads.maxPerRun, stopSignal, clock = realClock, onProgress = () => {}, log = () => {} }) {
  const { ipaReads, hostBackoff, offline } = config;
  const startedAt = clock.now();
  const selection = selectWork(urls, store.facts, { now: startedAt, budget });
  const summary = {
    ...selection,
    total: selection.work.length,
    done: 0,
    ok: 0,
    failed: 0,
    unreadable: 0,
    failures: [],
    skippedHosts: [],
    stoppedReason: null,
  };
  delete summary.work;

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
        inFlight: 0,
        skipped: false,
      });
    }
    hosts.get(key).queue.push(url);
  }

  // Offline detection: no HTTP answer from any host, several times in a row, across the hosts that have work.
  const network = { streak: 0, streakHosts: new Set(), offlineSince: null };
  const activeHostCount = () => [...hosts.values()].filter((h) => !h.skipped && (h.queue.length > 0 || h.inFlight > 0)).length;
  const gotAnswer = () => {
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

  const save = (url, record) => {
    store.append(record);
    summary.done += 1;
    if (record.status === STATUS.OK) summary.ok += 1;
    else {
      summary[record.status] += 1;
      summary.failures.push({ url, status: record.status, reason: record.reason, tries: record.tries });
    }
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
        gotAnswer();
        host.troubleSince = null;
        host.attempt = 0;
        save(url, { url, status: STATUS.OK, checkedAt: new Date(clock.now()).toISOString(), ...facts });
      } catch (error) {
        if (error instanceof HostTroubleError) {
          host.queue.unshift(url);
          if (error.status !== null) gotAnswer();
          else noAnswer(host);
          backOff(host, error, requestStartedAt);
        } else if (stopSignal?.aborted && error?.name === 'AbortError') {
          host.queue.unshift(url);
        } else {
          gotAnswer();
          const reason = error instanceof FileError ? error.message : `Unexpected error: ${error?.message ?? error}`;
          save(url, failureRecord(url, reason, store.facts.get(url), { now: clock.now(), maxTries: ipaReads.maxTries }));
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
  summary.notAttempted = summary.total - summary.done;
  summary.elapsedMs = clock.now() - startedAt;
  return summary;
}

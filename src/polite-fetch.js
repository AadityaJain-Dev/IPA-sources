// Being polite to hosts (spec "Budget and politeness", "Failure handling"): per-host concurrency and delay, backoff,
// hosts unreachable for a week and the offline stop. `createHostRules` holds these rules for IPA inspection and for
// `createPoliteFetch`, the GET for feeds, so one set of rules can serve both.
import { HostTroubleError, ConnectionError, FileError, parseRetryAfter } from './ipa-reader.js';
import { limitedFetch, SLOW_DOWN } from './limited-fetch.js';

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

/** Hosts still unreachable at `now`, from the saved host state (host → { reason, since, nextCheckAt }). */
export function unreachableHosts(hostState, now) {
  return new Map([...hostState].filter(([, record]) => Date.parse(record.nextCheckAt) > now));
}

/**
 * The state of every host asked in one run, and what happens to it. Options:
 * - config: validated config (ipaReads.concurrency and delayMs, hostBackoff, offline)
 * - hostState: Map host → { reason, since, nextCheckAt } of unreachable hosts; updated in place, the caller saves it
 * - checkInternet(): resolves true when the internet works (asked before a host is marked unreachable)
 * - clock: { now, sleep(ms, signal) }; log(message)
 *
 * A request is `start(host)`, then how it went, then `end(host)`. How it went is one of:
 * - `succeeded`: it brought what was asked for
 * - `answered`: the host answered, with nothing to back off for
 * - trouble with a status: `answered`, then `backOff`
 * - trouble with no answer: `await unreachable`, and unless that is true, `noAnswer` then `backOff`
 * Each step is its own call so that a caller decides what happens between them. `name` replaces the host in log lines.
 */
export function createHostRules({ config, hostState = new Map(), clock = realClock, checkInternet = async () => false, log = () => {} }) {
  const { ipaReads, hostBackoff, offline } = config;
  const hosts = new Map();
  // Offline detection: no HTTP answer from any host, several times in a row, across the hosts that have work.
  const network = { streak: 0, streakHosts: new Set(), offlineSince: null };

  const host = (key) => {
    if (!hosts.has(key)) {
      hosts.set(key, {
        key,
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
        waiting: [],
        skipped: false,
        skipReason: null,
      });
    }
    return hosts.get(key);
  };

  const answered = (host, name = host.key) => {
    host.noAnswerTries = 0;
    host.lastAnswerAt = clock.now();
    if (hostState.delete(host.key)) log(`${name} answers again.`);
    network.streak = 0;
    network.streakHosts.clear();
    if (network.offlineSince !== null) {
      log('Back online, continuing.');
      network.offlineSince = null;
    }
  };

  /** Counts a request no host answered; `activeHosts` is how many hosts still have work. */
  const noAnswer = (host, activeHosts) => {
    network.streak += 1;
    network.streakHosts.add(host.key);
    if (network.offlineSince === null && network.streak >= 3 && network.streakHosts.size >= Math.min(2, activeHosts)) {
      network.offlineSince = clock.now();
      log(`No host is answering; the internet looks down. Retrying every ${offline.retryEverySeconds} s for up to ${offline.giveUpAfterMinutes} min.`);
    }
  };

  /**
   * Pauses the host after a HostTroubleError, or skips it for the run when it has been in trouble too long
   * (`onGiveUp`). While the internet looks down, `onOffline` is called once it has been down too long.
   */
  const backOff = (host, error, requestStartedAt, { name = host.key, onOffline, onGiveUp = () => {} }) => {
    const now = clock.now();
    if (network.offlineSince !== null) {
      host.pausedUntil = now + offline.retryEverySeconds * 1000;
      host.pausedAt = now;
      if (now - network.offlineSince >= offline.giveUpAfterMinutes * MINUTE) onOffline();
      return;
    }
    // Several parallel requests often fail together: count one escalation per pause.
    if (requestStartedAt < host.pausedAt) return;
    host.troubleSince ??= now;
    if (now - host.troubleSince >= hostBackoff.giveUpAfterMinutes * MINUTE) {
      host.skipped = true;
      host.skipReason = error.message;
      onGiveUp();
      log(`Skipping ${name} for the rest of this run: still failing after ${hostBackoff.giveUpAfterMinutes} min (${error.message}).`);
      return;
    }
    host.attempt += 1;
    const exponential = Math.min(MINUTE * 2 ** (host.attempt - 1), hostBackoff.maxWaitMinutes * MINUTE);
    const wait = error.retryAfterMs !== null ? Math.min(error.retryAfterMs, hostBackoff.giveUpAfterMinutes * MINUTE) : exponential;
    host.pausedUntil = now + wait;
    host.pausedAt = now;
    log(`Pausing ${name} for ${Math.round(wait / 1000)} s (${error.message}).`);
  };

  // A host that gives no answer several times while the internet works is skipped. One that never answered in this run
  // is unreachable from here and checked again after hostBackoff.recheckAfterDays days. One that did answer had a
  // passing fault: it is skipped for this run only, and nothing is saved.
  const otherHostAnswered = (host) => [...hosts.values()].some((h) => h !== host && clock.now() - h.lastAnswerAt < 5 * MINUTE);
  /** Counts a request the host did not answer. True when the host is skipped, so nothing else is to be done. */
  const unreachable = async (host, error, requestStartedAt, events = {}) => {
    if (requestStartedAt > host.lastNoAnswerAt) {
      host.noAnswerTries += 1;
      host.lastNoAnswerAt = clock.now();
    }
    if (host.noAnswerTries < hostBackoff.unreachableAfterTries || host.skipped) return host.skipped;
    if (otherHostAnswered(host)) return mark(host, error, events);
    host.checking ??= Promise.resolve(checkInternet()).catch(() => false).finally(() => { host.checking = null; });
    const online = await host.checking;
    if (online && !host.skipped) mark(host, error, events);
    return host.skipped;
  };
  const mark = (host, error, { name = host.key, onUnreachable = () => {}, onGiveUp = () => {} }) => {
    const now = clock.now();
    host.skipped = true;
    host.skipReason = error.message;
    // The internet works, so this was not an outage.
    network.streak = 0;
    network.streakHosts.clear();
    network.offlineSince = null;
    if (host.lastAnswerAt > -Infinity) {
      onGiveUp();
      log(`Skipping ${name} for the rest of this run: it answered earlier, then stopped answering (${error.message}).`);
      return true;
    }
    const record = { reason: error.message, since: new Date(now).toISOString(), nextCheckAt: new Date(now + hostBackoff.recheckAfterDays * DAY).toISOString() };
    hostState.set(host.key, record);
    onUnreachable(record);
    log(`${name} is unreachable from here (${error.message}); skipping it until ${record.nextCheckAt.slice(0, 10)}.`);
    return true;
  };

  return {
    hostState,
    host,
    /** How long until the next request to the host may start. */
    waitMs: (host) => Math.max(host.pausedUntil, host.nextStartAt) - clock.now(),
    /** Books a request to the host and returns the time it starts. */
    start(host) {
      const now = clock.now();
      host.nextStartAt = now + ipaReads.delayMs;
      host.inFlight += 1;
      return now;
    },
    end(host) {
      host.inFlight -= 1;
      for (const resolve of host.waiting.splice(0)) resolve();
    },
    /** Resolves when a request to the host ends. */
    released: (host) => new Promise((resolve) => host.waiting.push(resolve)),
    answered,
    /** The host answered with what was asked for, so its backoff starts again from the beginning. */
    succeeded(host, name) {
      answered(host, name);
      host.troubleSince = null;
      host.attempt = 0;
    },
    noAnswer,
    unreachable,
    backOff,
  };
}

/** Why a request got no answer. The message never holds the URL or host when there is a `label`. */
function noAnswerError(error, { timeoutMs, label }) {
  if (error?.name === 'TimeoutError' || error?.name === 'AbortError' || error?.cause?.name === 'TimeoutError') {
    return new HostTroubleError(`timed out after ${timeoutMs} ms`);
  }
  const code = error?.cause?.code ?? error?.code;
  if (typeof code === 'string' && /^[A-Z0-9_]+$/.test(code)) return new ConnectionError(code);
  return new ConnectionError((label === undefined && error?.message) || 'connection failed');
}

/** HTTPS without a login: fetch refuses a URL with one, which would read as a host that does not answer. */
const askable = (url) => url.protocol === 'https:' && !url.username && !url.password;

/**
 * Makes `get(url, { maxBytes, maxHops, headers, label })`, a limitedFetch that keeps the host rules. It takes the
 * options of createHostRules, or `rules` to share with IPA inspection (hostState, checkInternet and log are then
 * those of `rules`).
 *
 * `get` resolves to { response, url, data } for every answer but 403, 429 and 503, which pause the host before it
 * is asked again. It throws HostTroubleError when the host cannot be used (skipped, unreachable, no internet) and
 * FileError for a URL it cannot ask. Only HTTPS without a login is asked, redirects included. `label` stands for the URL and host
 * in every log line and error, for feeds whose address is private.
 */
export function createPoliteFetch({ fetch = globalThis.fetch, config, hostState, clock = realClock, checkInternet, log, rules = createHostRules({ config, hostState, clock, checkInternet, log }) }) {
  const { userAgent, timeoutMs } = config.ipaReads;
  const calls = new Map(); // host → calls waiting for it or being answered by it
  const count = (host, change) => calls.set(host, (calls.get(host) ?? 0) + change);
  const activeHosts = () => [...calls].filter(([host, n]) => n > 0 && !host.skipped).length;
  let offline = false;

  /** Waits for this call's turn on the host and books the request. Returns the time it starts. */
  async function turn(host, name) {
    for (;;) {
      if (offline) throw new HostTroubleError(`${name}: not requested, the internet is down`);
      if (host.skipped) throw new HostTroubleError(`${name}: skipped for the rest of this run`);
      const held = unreachableHosts(rules.hostState, clock.now()).get(host.key);
      if (held) throw new HostTroubleError(`${name}: unreachable from here, checked again after ${held.nextCheckAt.slice(0, 10)}`);
      if (host.inFlight >= host.concurrency) await rules.released(host);
      else if (rules.waitMs(host) > 0) await clock.sleep(rules.waitMs(host));
      else return rules.start(host);
    }
  }

  return async function get(address, { maxBytes, maxHops = 5, headers, label } = {}) {
    if (!(maxBytes >= 0)) throw new TypeError('get needs maxBytes');
    const name = label ?? String(address);
    if (!URL.canParse(address) || !askable(new URL(address))) throw new FileError(`${name}: not an HTTPS URL`);
    const sent = { ...Object.fromEntries(new Headers(headers)), 'user-agent': userAgent };

    for (;;) {
      let host = null; // the host of the request under way
      let startedAt = 0;
      const redirected = []; // the hosts that sent this attempt on
      const leave = () => {
        if (!host) return;
        rules.end(host);
        count(host, -1);
        host = null;
      };
      // Called before every request, so each host a redirect leads to is asked by its own rules.
      const before = async (url) => {
        if (host) {
          // It answered with a redirect. Its backoff starts over only when the whole chain ends well.
          rules.answered(host, label);
          redirected.push(host);
          leave();
        }
        const next = rules.host(hostKey(url.href));
        count(next, 1);
        try {
          startedAt = await turn(next, name);
        } catch (error) {
          count(next, -1);
          throw error;
        }
        host = next;
      };

      try {
        let trouble;
        try {
          const result = await limitedFetch(address, {
            fetch,
            headers: sent,
            signal: () => AbortSignal.timeout(timeoutMs),
            follow: askable,
            maxHops,
            maxBytes,
            before,
          });
          const { status, ok, headers: received } = result.response;
          if (!SLOW_DOWN.includes(status)) {
            for (const passed of redirected) rules.succeeded(passed, label);
            if (ok || (status >= 300 && status < 400)) rules.succeeded(host, label);
            else rules.answered(host, label);
            return result;
          }
          trouble = new HostTroubleError(`HTTP ${status}`, { status, retryAfterMs: parseRetryAfter(received.get('retry-after'), clock.now()) });
        } catch (error) {
          if (error instanceof HostTroubleError) throw error; // from `before`
          // The error names the address it could not parse, so it is not passed on.
          if (error?.code === 'ERR_INVALID_URL') {
            rules.answered(host, label);
            throw new FileError(`${name}: redirects to an invalid URL`);
          }
          trouble = noAnswerError(error, { timeoutMs, label });
        }
        if (trouble.status !== null) rules.answered(host, label);
        else if (!(await rules.unreachable(host, trouble, startedAt, { name: label }))) rules.noAnswer(host, activeHosts());
        if (!host.skipped) rules.backOff(host, trouble, startedAt, { name: label, onOffline: () => { offline = true; } });
        if (offline || host.skipped) throw new HostTroubleError(`${name}: ${trouble.message}`, trouble);
      } finally {
        leave();
      }
    }
  };
}

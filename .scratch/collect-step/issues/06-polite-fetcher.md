# 06: A polite fetcher shared with IPA inspection

Status: ready-for-agent
Blocked by: nothing

Spec: [../spec.md](../spec.md), *Polite fetcher*

Test-first, with the fake host in `test/helpers/fake-host.js` and a fake clock.

- A new module, `src/polite-fetch.js`: `createPoliteFetch({ fetch, config, hostState, clock, checkInternet, log })` returns `get(url, { maxBytes, maxHops, headers, label })`. It resolves to `{ response, url, data }`, like `limitedFetch`.
- It applies the host rules that live inside `inspect()` today (`src/inspector.js`):
  - per-host concurrency (`ipaReads.concurrency`) and `ipaReads.delayMs`
  - backoff on 403, 429 and 503, honouring `Retry-After` (`hostBackoff`)
  - unreachable hosts from `hostState`, skipped and marked as today
  - the offline stop (`offline`)
  - the bot User-Agent; HTTPS only
- Move those rules out of `inspect()` into one place that both use. `inspect()` keeps its queue, budget and retry records, and behaves exactly as before.
- `label`, when given, replaces the URL and host in every log line and error message, for private feeds.
- Nothing calls `get` yet. feed-collector/02 is the first user.
- `docs/design.md`: *Budget and politeness* says feeds and IPAs share one polite fetcher. *Code and tests* lists the module.
- Touches `src/inspector.js`, `src/limited-fetch.js` and the new `src/polite-fetch.js`. ipa-reread/12 also touches inspection, so check the roadmap's shared-files table.

**Acceptance**

- Every existing inspector test passes unchanged.
- New tests for `get`:
  - two requests to one host with concurrency 1 run one after the other, `delayMs` apart
  - a 429 with `Retry-After: 120` pauses that host 120 s
  - a host in `hostState` is not requested
  - a body over `maxBytes` gives `data: null`
  - more redirects than `maxHops` stop at the last one
  - an `http://` URL is refused
  - with `label` set, no log line or error holds the URL or host

## Comments

- Built with one optional addition to the signatures above: `rules`. For a feed and IPA inspection to share a pause, the caller (feed-collector/02) makes one `createHostRules({ config, hostState, clock, checkInternet, log })` and passes it as `rules` to both `createPoliteFetch` and `inspect()`; without it each keeps its own. `src/limited-fetch.js` needed no change.

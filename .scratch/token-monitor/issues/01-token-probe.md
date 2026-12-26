# 01: Token probe module

Status: ready-for-agent
Type: task

Spec: [../spec.md](../spec.md). Vocabulary: [GLOSSARY.md](../../../GLOSSARY.md).

## What to build

`src/token-probe.js`, pure and testable with the fake fetch in `test/helpers/fake-host.js` (no network in tests):

- `readCurrentToken({ fetch, url, userAgent })`: stream `url` (`config.aggregateURL`), find the first `fastsign.dev/d/<token>/` and return `{ token, sampleURL }` (`sampleURL` is that full file URL, up to the closing quote). Abort the stream once found or after 64 KB; reject with a clear error if there is none or the request fails. Never read the whole 25 MB.
- `checkOldToken({ fetch, sampleURL, previousToken, userAgent })`: build the same file's URL under `previousToken` and `GET` it with `Range: bytes=0-0`; return `{ status, honouredRange }` (`honouredRange` true when 206). A network error returns `{ status: null, error }`. Never download more than the first byte: abort the body.
- `nextLogEntry(lastEntry, current, oldCheck, now)`: returns `null` when the token is unchanged, else `{ seenAt, token, previousToken, previousSeenAt, intervalMinutes, oldToken: { status, honouredRange } }`. `intervalMinutes` is the time since `previousSeenAt`. The first ever entry has `previousToken: null`.

## Acceptance

- Tests: token found in the first chunk of a large streamed body and the stream is cancelled; no token raises; unchanged token gives `null`; a change gives the entry with the interval; old-token check maps 200/206/404 and a thrown error.
- No dependency added. `npm test` passes.

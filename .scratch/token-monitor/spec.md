# Token monitor: watch the fastsign.dev token and whether old tokens still download

Status: needs-triage

Written 2026-12-26 (draft, from the "never tried: 2274" investigation). Vocabulary: [GLOSSARY.md](../../GLOSSARY.md). Facts: [docs/aggregate-repo.md](../../docs/aggregate-repo.md).

## Goal

Learn how often the `<token>` in `fastsign.dev/d/<token>/<handle>/<file>` changes, and whether files under an old token still download. Our **Source Files** link straight to these URLs and are rebuilt once a day (03:00 UTC); if old tokens die quickly, users get dead links until the next build.

## What is known (2026-12-26)

- One token per snapshot, shared by every file; about 6 tokens in 6 days of runs. One token was seen for at least 7.5 hours. The exact interval is unknown.
- `repo.json` ignores `Range` (the whole 25 MB comes back), sends `Last-Modified` and `Cache-Control: max-age=300`. The first token is at byte offset ~10,600.
- A `HEAD` on one file per old token answered 200 for all six. HEAD on fastsign.dev is not trustworthy (no `Content-Length`); a real GET is the test.
- The facts store is already independent of the token (the **Facts key**), so this spec is only about links and measurement.

## Design (draft)

- A separate workflow `.github/workflows/token-monitor.yml`, hourly cron, its own concurrency group (not `publish`), so a long build never delays it.
- Each run: stream `repo.json`, read the first `/d/<token>/`, abort after about 16 KB. Compare with the last token in the log.
- On a change: record `{ seenAt, token, previousToken, previousSeenAt }`. Also `GET` one byte (`Range: bytes=0-0`) of a file under the previous token and record the HTTP status and whether the server honoured the range.
- Every run: write one summary line to the job summary. Never fail the job on a token change.
- The log is `token-log.jsonl` on a separate branch, committed only when the token changes (about daily), so it triggers no Cloudflare deploy.
- Cron is loose (delays of 10 to 30 minutes), so the log gives an interval with that margin.

## Open questions

- Does an old token stop working, and after how long? (The one-byte GET on the previous token answers it, run after run.)
- If it does, should a token change trigger `publish.yml` through `workflow_dispatch`, so links stay fresh? Decide after one or two weeks of data.
- Do stores cache **Source Files** longer than the token lives?

## Out of scope

- Changing how download links are published. This only measures.

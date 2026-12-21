# 05 IPA inspector with facts store, backoff and resume

Status: ready-for-agent
Type: task
Blocked by: 04

Spec: "IPA inspection" (all subsections).

## Do
- Per URL: HEAD for size, explicit-range tail read, central directory read, Info.plist read → facts record (`ok` with size, extensions, libraries, real bundle ID, min iOS, device family, versions; or `failed`/`unreadable` with reason, tries, next retry).
- Facts store: append-only JSONL during a run, tolerant of a broken last line; compaction (latest per URL, sorted by URL).
- Scheduler: per-host concurrency + delay, per-run budget, retry spacing in days, `maxTries`.
- Per-host backoff on 429/403/503/timeouts (honour `Retry-After`, exponential to `maxWaitMinutes`, skip host after `giveUpAfterMinutes`); offline detection (all hosts failing) → retry each minute, stop after `giveUpAfterMinutes`.
- Graceful Ctrl+C (finish in-flight, save) and second Ctrl+C exits; live progress line.

## Done when
- Tests with an injected fake `fetch` and fake clock: success, GitHub-style 501 on suffix range avoided, broken zip, 429 backoff, offline stop, resume skipping `ok` URLs, compaction.

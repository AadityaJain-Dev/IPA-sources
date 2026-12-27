# 23: A host that answered this run is skipped for the run only, not for a week

Status: ready-for-agent
Blocked by: nothing

Spec: [../spec.md](../spec.md). The rule lives in `docs/design.md`, *Failure handling* (the row "One host gives no answer").

## Problem

`src/polite-fetch.js`, `unreachable()` / `mark()`: after `hostBackoff.unreachableAfterTries` (3) unanswered requests while the internet works, a host is written to `hosts.json` as unreachable and skipped for `hostBackoff.recheckAfterDays` (7) days.

That is right for a host that never answers from this network. It is wrong for a host that was answering a moment ago. During the 2026-12-28 split seed, github.com answered 6,886 reads on one computer, then timed out three times. It was marked unreachable until 2027-01-03, and the run held back 1,742 tweak reads. github.com serves about 14,000 of the 16,588 IPAs. On Actions, the same blip would stop every new GitHub read for a week.

## What to build

1. In `unreachable()`, a host that answered earlier in the same run (`host.lastAnswerAt` set during this run) is not marked for a week. It is skipped for the **rest of this run only**:
   - no `hosts.json` record is written
   - its jobs are left for the next run, and the run report lists it under *Hosts skipped this run*, with the reason, the way a rate-limited host is today
   - the next run tries it normally
2. A host that has not answered at all in this run keeps today's rule: marked unreachable and rechecked after 7 days.
3. The same holds for the IPA reads and the passes. They already share one set of host rules, so the change is made once.
4. Nothing else changes: the backoff, the offline stop, `--recheck-hosts` and rate limits (403, 429 and 503 never mark a host unreachable).
5. `docs/design.md`, *Failure handling*: add the rule to the "no answer" row.

## Acceptance

- `npm test` passes, with tests using the fake clock:
  - a host that answers, then gives no answer 3 times while another host answers: it is skipped for the run, `hostState` gets no record, and the summary lists it as skipped this run
  - a host that never answers in the run, while another host answers: marked unreachable for 7 days, as today
  - a run that starts with a skipped-this-run host: it is tried normally
- Passes: a pass whose host was skipped this run leaves its keys for the next run and doesn't mark them failed.

## Comments

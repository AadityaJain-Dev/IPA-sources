# Seed always merges the publish branch's facts first

Status: needs-triage

Written 2026-12-26 (draft, from the "seed reads 3k IPAs" follow-up to the never-tried investigation). Vocabulary: [GLOSSARY.md](../../GLOSSARY.md). Behaviour today: [docs/design.md](../../docs/design.md) *Local seed run*.

## Goal

`npm run seed` should never re-read an IPA that the `publish` branch already has a record for. Today a seed started with an old local facts store re-reads everything `publish` learned since.

## What happens today (measured 2026-12-26)

- `seed` merges `_state/ipa-facts.jsonl` from `publish` only when there is **no** local facts store (`src/cli.js`, `seed`).
- A local store from the first seed (2026-12-22, about 14,000 records) is never refreshed. Meanwhile the daily runs read about 1,000 IPAs a day and two `seed:upload` runs added more, so `publish` held about 24,800 records (16,853 after the Facts key migration).
- Result: against the live Aggregate Repo, 2,725 of 16,552 URLs were never tried locally (2,720 on github.com), and the seed re-read them. They were already `ok` on `publish`.
- The workaround is to run `npm run seed:download` first. Nothing says so, and a person who forgets wastes hours of reads and GitHub requests.

## Design (draft)

- At the start of every `seed`, merge the `publish` branch's facts store into the local one, as `seed:download` does (an `ok` record wins, otherwise the newer attempt; records that share a **Facts key** are combined).
- Say what it did on stderr: `Merged N IPA records from origin/publish (now M).`
- If the branch cannot be reached, continue with the local store and say so (offline seeds must still work). An empty local store with no reachable branch still starts from scratch, as today.
- `--no-download` skips the merge, for a person who wants to seed from the local store alone. The default is to merge.
- `seed:download` stays as a command that merges and stops, for a person who only wants the merge.
- `hosts.json` is never merged: reachability depends on the network (unchanged).
- Records a `publish` run marked `missingSince` (see the facts store pruning) come along with the merge. A seed run does not prune; only the daily build does.

## Risks

- **Stale `publish` overwriting newer local work.** It cannot. The rule is `pickRecord` in `src/facts-store.js`, the one `seed:download` and `seed:upload` already use: an `ok` record beats a non-`ok` one, otherwise the newer attempt wins, and a tie goes to the incoming (`publish`) record.

  | Local | Publish | Kept |
  |---|---|---|
  | `ok`, newer | `ok`, older | local |
  | `ok`, older | `ok`, newer | publish |
  | `ok`, any age | `failed` or `unreadable`, any age | the `ok` one |
  | `failed`, newer | `failed`, older | local (its try count and retry time carry over) |
  | `failed`, older | `failed`, newer | publish |

  Two cases to know about. An old `ok` beats a newer `failed`: the `ok` record is facts about the IPA's contents and a later failure can be a hiccup; if the file is really gone, pruning removes the record after 30 days missing. A tie between equal timestamps goes to `publish`, which is harmless because equal timestamps mean the same read. `seed:upload` merges again with the same rule, so it cannot replace a newer record on `publish` with an older one either.
- **One more network call at the start.** It is a `git fetch` of one branch; the cost is seconds. A slow or failing fetch must not block the seed (see above).
- **Surprise for someone who wants a clean re-read.** They delete `.cache/_state/ipa-facts.jsonl` and pass `--no-download`, and the README says so.

## Acceptance

- A seed with an older local store and a newer `publish` store reads only the URLs neither has.
- A seed with no reachable branch runs from the local store and reports that it could not merge.
- `--no-download` makes no git call.
- `docs/design.md` *Local seed run* and the `seed` help text describe the new default.

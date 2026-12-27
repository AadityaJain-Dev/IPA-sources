# 22: Split the seed across computers

Status: ready-for-agent
Blocked by: nothing (private-state/05 and 12–16 are done)

Spec: [../spec.md](../spec.md), and `docs/design.md` *Local seed run* and *Passes*

The re-read (step 17) reads every IPA and then every pass key, which is many hours and many GB on one computer. The maintainer has two computers on different networks. The results already travel through the **Backend**, and `seed:upload` merges, so two computers never lose each other's work. But two seeds started at once read the same IPAs in the same order. This step lets each read its own part.

Test-first.

- **`--part i/n`** for `seed` (for example `--part 1/2` and `--part 2/2`). `n` is from 2 to 16, and `i` from 1 to `n`. Anything else stops the command before any network or git call, with a clear message.
- **Which IPAs.** A computer reads only the IPAs whose part is its own. The part comes from the SHA-1 of the **Facts key**, the same hash that picks the facts store file (`shardFileOf` in `src/facts-store.js`). Any fixed rule over that hash will do, as long as the `n` parts never overlap and together cover every IPA. Write a test that proves both.
  - Every other selection rule is unchanged inside a part: the order, retries, rechecks, upgrades below the **Facts version**, and the archive restore.
- **Which pass keys.** Each pass reads only the keys whose part is its own, by the same kind of hash over the pass key (`src/passes.js`). A pass key comes from the IPA facts, so a computer knows only the keys of the IPAs it holds facts for. The flow below handles that with a second round.
- **The flow**, written into the README section *Running the seed*:
  1. Each computer runs `npm run seed -- --part i/n` and then `npm run seed:upload -- --part i/n`.
  2. When all are uploaded, each runs the same two commands again. The seed first merges the **Backend**, so it now has every IPA's facts, finds no IPA left in its part, and reads its part of the remaining pass keys.
  - A seed without `--part` behaves exactly as today.
- **`seed:upload --part i/n`.** The "IPAs were never attempted" check counts only that part's IPAs, so a finished part uploads without `--force`. Everything else in the upload is unchanged. The upload merges with what the **Backend** already holds, so two computers can upload in any order and even at the same moment: a push that loses the race pulls, merges and pushes again (check that `pushState` already does this, and test it with two local clones of one bare repository).
- **The seed report and progress line** say which part ran (for example `part 1 of 2`), and the report's counts cover that part.
- **Politeness.** The per-host limits apply on each computer, as today. Two networks double the total rate to a host, as the first seed did on two computers. Say so in *Budget and politeness*.
- `docs/design.md` *Local seed run* and the README are updated. `AGENTS.md` needs no change.

Touches `src/cli.js`, `src/pipeline.js` (`runSeed`, the work selection), `src/passes.js`, `src/seed-upload.js`, the README and `docs/design.md`. Step 18 runs in parallel and edits `src/source-file.js`. Keep out of that file.

**Acceptance**

- Tests:
  - the parts never overlap and cover every IPA and every pass key (for `n` = 2, 3 and 16)
  - `--part` is checked before any network or git call
  - a seed with `--part 1/2` reads only its IPAs and its pass keys
  - two parts run one after the other against one local bare repository end with the same facts and pass stores as a single seed. This includes the second round that reads the pass keys of the other part's IPAs.
  - `seed:upload --part` counts only its own part as never attempted
  - two uploads racing to one bare repository both land
  - a seed without `--part` is unchanged
- No test touches the real **Backend**.

## Comments

- Built. Two points differ from, or go beyond, the text above:
  - "The same facts and pass stores as a single seed" holds when builds under one key agree (the tests' case). A computer reads a key from the best build it knows at the time, so where builds differ (the names a tweak file is seen under and the strings matched by them; the newest build with an icon), a split seed can record an older build's data. See `docs/design.md` *Local seed run*.
  - Added: the README ends with a whole `npm run seed` for leftovers (a host one network blocks is never tried for that half); `seed` and `seed-upload` stop when npm kept `--part` for itself (a lost `--`); the upload's "never attempted" message without `--part` now mentions `--part`.

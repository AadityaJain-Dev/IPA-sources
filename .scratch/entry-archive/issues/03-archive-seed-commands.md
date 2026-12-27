# 03: The archive in the seed commands

Status: ready-for-agent
Blocked by: 02, private-state/05

Spec: [../spec.md](../spec.md), *Seed and copies*

Test-first, with local bare repositories, as private-state/05's tests do.

- Add `entries.jsonl` to private-state/03's list of state files, with the merge rule `mergeArchives` (step 01).
- `seed:download` (and the merge at the start of `seed`) brings the **Backend**'s archive into `.cache/_state`, merged by **Facts key**. `--no-download` still skips it.
- `seed:upload` pushes it with the facts store.
- `runSeed` inspects every archived **Entry** not from an excluded origin, as `runBuild` does after step 02, not only today's inputs.
- README *Running it*: say the archive moves with the facts store.
- `docs/design.md`:
  - *Local seed run*: the seed downloads and inspects the archive
  - *Commands*: what `seed-upload` and `seed-download` move
- Touches `src/seed-upload.js`, `src/cli.js` and `src/pipeline.js` (`runSeed`). private-state/05 also touches the first two.

**Acceptance**

- Upload then download on a fresh clone gives the same archive.
- Two archives with different lines merge into the union, with the newer `lastSeen` per key.
- A `runSeed` test inspects the IPA of an archive-only **Entry** that today's inputs no longer list.

## Comments

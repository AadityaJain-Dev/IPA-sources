# 21: Split the facts store into 16 files

Status: ready-for-agent
Blocked by: nothing

Spec: [../spec.md](../spec.md), *Risks* (facts store size)

Test-first, in `src/facts-store.js`, `src/state-files.js` and `src/seed-upload.js`. Roadmap decision 27.

Step 02 measured the facts store at 8.2 MB today and 43 MB with version 2 facts, even after trimming `tweakFiles` (step 04). It only grows, and GitHub refuses any file over 100 MiB, in the **Backend** too. One big file is also rewritten on every run.

- The store becomes a folder, `ipa-facts/`, of 16 files, `0.jsonl` … `f.jsonl`. A record goes to the file named by the first hex digit of the SHA-1 of its **Facts key** (`node:crypto`), so the files stay even, whatever the URLs look like.
- `openFactsStore` reads every file in the folder. `compact()` rewrites only the files whose records changed.
- **Migration:** when the folder is missing and the old single `ipa-facts.jsonl` exists, it is read, written out as the folder, and then deleted, in the same run. A run that finds both uses the folder, and reports the old file as left over.
- The state-file list (`STATE_FILES`) names `ipa-facts/` with the `facts` merge rule applied file by file. `seed:upload` and `seed:download` move the folder. Uploading a local old-style store refuses with a message saying to run `seed` once first.
- `ipa-facts-archive.jsonl` (private-state 07) stays one file for now; it is small.
- `docs/design.md`: *IPA facts*, *Outputs* and the state-file list. README if it names `ipa-facts.jsonl`.
- Touches `src/facts-store.js` (also private-state 07 and ipa-reread 04), `src/state-files.js` and `src/seed-upload.js` (also private-state 05). private-state 05 and 07 wait for this step.

**Acceptance**

- A store of 1,000 records spreads over all 16 files, and a reload gives the same records.
- Changing one record rewrites one file only (checked by modification time or content of the others).
- Migration: an old `ipa-facts.jsonl` becomes the folder with identical records, and the old file is gone. A folder plus an old file uses the folder and reports the leftover.
- Two state folders that changed different records in the same file merge by `pickRecord`, through `pushState` against a local bare repository.
- `npm test` passes, and a trial build (`npm run build -- --out .cache/trial --budget 0`) writes the same Source Files as before.

## Comments

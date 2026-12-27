# 03: The state-file list and the Backend sync module

Status: ready-for-agent
Blocked by: nothing

Spec: [../spec.md](../spec.md), *The state files are one list* and *More than one writer*

Test-first. Two small modules and one command, built on the git runner pattern of `src/seed-upload.js`.

- `src/state-files.js` exports `STATE_FILES`: one entry per state file or folder, with its path, its merge rule and whether the seed commands move it. Start with the spec's first five rows:
  - `ipa-facts.jsonl`: rule `facts` (`pickRecord` per record), seed yes
  - `variants.json`: rule `registry` (union by key; the pin already on the remote wins), seed no
  - `hosts.json` and `avatars/`: rule `ours`, seed never
  - `bridges.json`: rule `theirs` (the build never writes it), seed downloads it and never uploads it; its contents are never logged
  
  Later steps add rows here: [ipa-reread/12](../../ipa-reread/issues/12-pass-runner.md) (pass stores, rule `newer` on `checkedAt`), step 07 (`ipa-facts-archive.jsonl`) and [entry-archive/03](../../entry-archive/issues/03-archive-seed-commands.md) (`entries.jsonl`). A test fails when a merge rule has no implementation.
- `src/backend.js`:
  - `pullState({ remoteURL, dir })`: clone or fetch into `dir`, with a 30 s timeout per git call.
  - `pushState({ dir, message })`:
    - stage only paths in `STATE_FILES`; anything else in `dir` is left alone
    - commit only if something changed
    - push; on rejection fetch, rebuild the commit on the new tip with each file merged by its rule, and retry up to 3 times
    - if a `registry` merge would change a pin this writer already used, fail without pushing (the run then stops before it publishes)
    - fail loudly if it still can't push
  - The remote and its credentials come from the caller: the workflow's checkout, or the user's own git login. A token or `user:pass@` in any URL is replaced by `***` in logs and error messages.
- A CLI command for the workflow: `node src/cli.js state-push --state <dir> [--message <text>]`, which calls `pushState` on `dir` (a git clone) and exits 1 on failure.
- `docs/design.md`: *Commands* gets `state-push`; *Code and tests* gets the state-file list. Describe them as "a state folder that is a git clone", without the **Backend** (roadmap decision 12).
- Touches `src/cli.js`, as does step 02: see the roadmap's shared-files table.

**Acceptance**

- Tests with local bare repositories cover: first clone, nothing to commit, a clean push, a rejected push merged and retried, a `variants.json` merge that keeps both writers' new **Variants** and never changes an existing pin, a pin conflict that fails without pushing, `ours` and `theirs` files after a rejected push, a file outside the list never committed, and a redacted token in errors.
- A `state-push` test runs the command against a local bare repository.

## Comments

> *Implemented by AI (2026-12-27). Where the code reads the ticket more narrowly:*

- A merge rule applies only to a file both writers changed. A file one writer did not touch keeps the other's copy, so a stale clone cannot undo a newer `hosts.json` or bring back a pruned facts record.
- `bridges.json` is in the list but `pushState` never stages it.
- A "pin" covers a **Variant ID**, the real-ID keeper, and two new **Variants** not getting one ID.

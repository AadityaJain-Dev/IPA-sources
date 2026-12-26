# 07: Tweak files: each distinct one once

Status: ready-for-agent
Blocked by: 02, 04, 05

Spec: [../spec.md](../spec.md), *Separate passes*

Test-first. A new store, `_state/tweak-files.jsonl` (sorted, append then compact, like the facts store), keyed by `crc32:size`.

- After IPA reads, collect the distinct `.dylib` keys from `tweakFiles` that have no record. Download each one once, from any IPA that holds it, with a range read of that file only (size cap from step 02).
- Keep:
  - `sha256`
  - the names seen
  - the install name (`LC_ID_DYLIB`)
  - `loads` (via `src/macho.js`)
  - `strings`: `https://` URLs, and short strings containing the file's own name or a version number, capped in count and length

  Drop any string with `/Users/`, a home path or an email address. Never keep the file.
- Its own per-run budget and per-host politeness in `config.json`. It runs in the seed and, for new keys, on Actions.
- `seed:upload` / `seed:download` move the store with the facts store.

**Acceptance**

- Tests cover: dedupe by key, the strings filter (personal paths and emails dropped), a truncated or invalid Mach-O, budget and resume.
- Once this runs, the report says what `blatantspatch` is (its strings and loads), as a comment on the spec.

## Comments

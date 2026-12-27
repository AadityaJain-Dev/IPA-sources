# 13: Tweak files pass

Status: ready-for-agent
Blocked by: 02, 04, 05, 12, 19

Spec: [../spec.md](../spec.md), *Separate passes*

A pass (`src/tweak-files.js`), test-first. Store: `_state/tweak-files.jsonl`, keyed `crc32:size`, registered through step 12.

- Keys: distinct `.dylib` entries in `tweakFiles` across all records. Read each once from any IPA holding it (`readZipEntry`, step 19, cap from step 02).
- Keep:
  - `sha256`
  - the names seen
  - `installName` and `loads` (via `src/macho.js`), passed through the same filter as the strings below: an install name or load path holding `/Users/` or a home path is kept only as its last path component (step 05 notes these come straight from the binary)
  - `strings`: `https://` URLs, and short strings containing the file's own name or a version number, capped in count and length
  - `checkedAt` (step 12)

  Drop strings with `/Users/`, a home path or an email address. Never keep the file. Strings never appear in the run report or a log.
- `docs/design.md` *IPA inspection* (the pass and its store) and *Outputs* updated.

**Acceptance**

- Tests cover: the strings filter (home paths and emails dropped), dedupe, a non-Mach-O file, the store row registered in the state-file list.

## Comments

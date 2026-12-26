# 13: Tweak files pass

Status: ready-for-agent
Blocked by: 02, 04, 05, 12

Spec: [../spec.md](../spec.md), *Separate passes*

A pass (`src/tweak-files.js`), test-first. Store: `_state/tweak-files.jsonl`, keyed `crc32:size`.

- Keys: distinct `.dylib` entries in `tweakFiles` across all records. Read each once from any IPA holding it (`readZipEntry`, cap from step 02).
- Keep:
  - `sha256`
  - the names seen
  - `installName` and `loads` (via `src/macho.js`)
  - `strings`: `https://` URLs, and short strings containing the file's own name or a version number, capped in count and length

  Drop strings with `/Users/`, a home path or an email address. Never keep the file.

**Acceptance**

- Tests cover: the strings filter, dedupe, a non-Mach-O file.
- After the first real run, a comment on the spec says what `blatantspatch` is (its strings and loads).

## Comments

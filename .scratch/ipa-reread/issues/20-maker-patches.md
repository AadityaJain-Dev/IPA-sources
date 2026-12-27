# 20: Maker patches and `tweak-overrides.json`

Status: needs-triage

On hold (2026-12-27, roadmap decision 29): no maker-patch rule for now. Step 02 found `blatantspatch` with only 2 distinct contents across 11 **Apps**, so the 20/20 rule below misses it. Revisit with the full re-read's data (step 17).
Blocked by: 13

Once this is built, review the maker-patch list it gives on the full **Backend** and add any corrections to `tweak-overrides.json` (moved from step 17, done 2026-12-28). Start with `blatantsPatch.dylib` (8,269 builds) and `sideloadKeychainfixBlatants.dylib` (23).

Spec: [../spec.md](../spec.md), *How the new facts are used* (Tweaks)

Test-first. A pure module, `src/maker-patches.js`, and a new file `tweak-overrides.json` at the repository root (not `config.json`). Step 18 uses both. Roadmap decisions 20 and 21.

- **The rule.** A tweak file name (the `.dylib` file name, compared without case) is a **Maker Patch** when it appears with at least `MIN_CONTENTS` different contents (distinct `crc32:size`) across at least `MIN_APPS` different **Apps** (real bundle IDs). Start with 20 and 20, as named constants. Adjust them if step 02's numbers say so, and say why in the module.
- **The override file**, always winning over the rule:

  ```json
  {
    "ignore": { "<file name>": "reason", "sha256:<64 lowercase hex>": "reason" },
    "include": { "<file name>": "reason" }
  }
  ```

  - `ignore`: never listed as a tweak. `include`: always listed, even when the rule calls it a Maker Patch.
  - A key is a file name or `sha256:<hash>` (the hash from the tweak files store, step 13). A hash match beats a name match.
  - Ship it with empty maps. The maintainer edits it by hand when needed.
- `isMakerPatch({ name, sha256 }, { stats, overrides })` and a function that builds `stats` from the facts store.
- A test checks the file's format: both maps present, keys sorted, each key a file name or a valid `sha256:`, each reason a non-empty string, and no key in both maps.
- **Maker Patch** added to `GLOSSARY.md`. `docs/design.md` gets the rule and the file (*Facts Summary*, and the repository layout in *Code and tests*).

**Acceptance**

- Tests cover: a name over both thresholds, a name with many contents in one **App** (a normal tweak's versions, not a patch), a name under the thresholds, `ignore` and `include` by name and by hash, a hash beating a name, and a malformed override file.

## Comments

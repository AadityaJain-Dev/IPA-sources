# 02: Load Sources from sources/

Status: ready-for-agent
Blocked by: 01

Spec: [../spec.md](../spec.md)

Test-first.

- Move each of the 40 records to `sources/<slug>.json` (2-space indent, trailing newline), unchanged.
- `loadSources` takes the folder's records; a small reader in `src/sources.js` lists `sources/*.json` and checks each file name against its slug.
- Update `src/cli.js`, `src/pipeline.js`, `scripts/check-icons.js` and `scripts/bootstrap-sources.js` (writes one file per **Source**, refuses to overwrite one), and the tests and fixtures that build a `sources.json`.
- Delete `sources.json`.
- Update `docs/design.md` (*Sources*, *Source icons*, *Source File format*), `README.md` (*How it works* and *Repository layout*) and ADR-0001 (one sentence: the rules now live in `sources/`).

**Acceptance**

- A trial build writes the same **Source Files**, `index.json` and site, byte for byte, as before the change. Compare the two output folders.
- A file whose name differs from its slug, or a slug in two files, fails with a message naming the file.
- The icon test still passes: every file in `icons/` belongs to a **Source** with an `iconFrom`.

## Comments

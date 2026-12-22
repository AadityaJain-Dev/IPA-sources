# 02: source:check for Source files

Status: ready-for-agent
Blocked by: 01, per-source-files/02

Spec: [../spec.md](../spec.md)

Test-first, against a saved `repo.json` fixture and the fake host.

- `scripts/check-source.js` and `npm run source:check` with the *Every file* and *A Source file* checks; exit 1 on any failure.
- The check step in `test.yml` for changed `sources/` files.
- Change `docs/design.md`'s "a hand-written rule can move an owner's repository" to decision 7, and describe the check.
- Update both guides and the template: the check replaces the quoted **Entries**.

**Acceptance**

- A rule that takes only **Unclassified** **Entries** passes; one that takes **Entries** from a published **Developer Source** fails, naming it.

## Comments

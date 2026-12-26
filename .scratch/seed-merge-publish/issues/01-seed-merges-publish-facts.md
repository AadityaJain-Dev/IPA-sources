# Seed merges the publish branch's facts first

Status: ready-for-agent
Type: task

Implements the whole of [spec.md](../spec.md) (one ticket: the change is one small path in `src/cli.js` `seed`, plus docs).

## Do

- `seed` merges `publish`'s facts store into the local one at the start of every run (reuse `seedDownload` in `src/seed-upload.js`, which uses `pickRecord`), and reports `Merged N IPA records from origin/publish (now M).` on stderr.
- Unreachable branch: continue from the local store and say so on stderr.
- `--no-download` skips the merge and makes no git call.
- `seed-download` stays as a merge-and-stop command.
- Update `docs/design.md` *Local seed run*, the `seed` help text in `src/cli.js`, and the README seed section (clean re-read = delete `.cache/_state/ipa-facts.jsonl` and pass `--no-download`).

## Acceptance

See the spec's *Acceptance* section. Tests under `node --test` cover each of the four bullets.

# 09 Commands: build, seed, seed-upload

Status: ready-for-agent
Type: task
Blocked by: 02, 03, 05, 06, 07, 08

Spec: "Pipeline", "Local seed run".

## Do
- `build --out <dir>`: whole pipeline into a publish work folder (reads/writes `<dir>/_state/`).
- `seed`: inspection only, no budget, state under `.cache/`.
- `seed-upload`: compact, copy facts store into `_state/` of the `publish` branch (create orphan branch if missing), commit, push; refuse while IPAs were never attempted unless `--force`.

## Done when
- An end-to-end test runs `build` on the fixture with a fake fetch and checks the output tree.
- A local trial on the real `repo.json` with a small IPA budget succeeds and its output is reviewed.

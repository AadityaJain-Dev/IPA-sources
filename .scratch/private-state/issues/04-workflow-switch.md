# 04: Switch the workflow to the Backend

Status: ready-for-agent
Blocked by: 02, 03

Spec: [../spec.md](../spec.md), *Access*, *Order of writes*, *The `publish` branch*

Merges only after the maintainer fills the **Backend** (step 06, the merge gate). The agent never needs the **Backend** itself: everything here is tested from the YAML and the fixtures.

In `.github/workflows/publish.yml`:

- Before any checkout of the **Backend**, a step stops the run with "BACKEND_TOKEN or BACKEND_REPO missing" when `secrets.BACKEND_TOKEN` or `secrets.BACKEND_REPO` is empty.
- Check out the **Backend** into `./backend` with `actions/checkout`, `repository: ${{ secrets.BACKEND_REPO }}` and `token: ${{ secrets.BACKEND_TOKEN }}`. If that checkout fails, the run stops with "BACKEND_TOKEN missing or expired" before building. The name is never written in the workflow.
- Build with `--state backend`.
- Push the **Backend** first with `node src/cli.js state-push --state backend` (step 03). Commit and push `publish` only if that succeeded.
- Remove `_state/` from `publish` in the commit step (`git rm -r -q --ignore-unmatch _state` before `git add -A`). It is a no-op once gone.
- The artifact still uploads only `repo.json` and `report.md`; nothing from `backend/`.
- Set the bot's git name and email for both `backend` and `publish`.
- `.gitignore` gets `/backend/`.

Docs, now that the **Backend** is in use (roadmap decision 12; these moved here from step 01):

- `docs/design.md` *Workflow* (the new steps and their order) and *Outputs* (`_state/` lines leave `publish`; a short list of what the **Backend** holds, by the state-file list).
- `AGENTS.md`: the rules that mention `publish` and `_state` say state lives in the **Backend**, named by `BACKEND_REPO`. Keep "never commit `repo.json`", and add "never copy anything from the **Backend** into this repository, an issue or a PR".
- `docs/github-limits.md`: a line on a private repository's size guidance.
- Never write the **Backend**'s name anywhere.

**Acceptance**

- A YAML test like `test/token-monitor-workflow.test.js` (a new `test/publish-workflow.test.js`) checks:
  - the missing-secret check comes before the **Backend** checkout
  - the checkout uses `${{ secrets.BACKEND_REPO }}` and `${{ secrets.BACKEND_TOKEN }}`
  - the build passes `--state backend`
  - `state-push` comes before `git push origin HEAD:refs/heads/publish`
  - the commit step removes `_state`
  - the artifact paths are only `repo.json` and `report.md`
- `npm test` passes. The manual run is in step 06.

## Comments

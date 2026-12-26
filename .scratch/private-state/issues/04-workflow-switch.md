# 04: Switch the workflow to the data repository

Status: ready-for-agent
Blocked by: 02, 03, 06

Spec: [../spec.md](../spec.md)

In `.github/workflows/publish.yml`:

- Check out `AadityaJain-Dev/IPA-sources-data` into `./data` with `actions/checkout` and `token: ${{ secrets.DATA_REPO_TOKEN }}`. A missing or failing checkout stops the run with "DATA_REPO_TOKEN missing or expired" before building.
- Build with `--state data`.
- Push `data` with `pushState` **first**. Commit and push `publish` only if that succeeded.
- The first run removes `_state/` from `publish`.
- Check the run report and artifact: no `_state` records, checksums, `appStore` fields or tweak-file strings.
- `docs/design.md` *Workflow* and *Outputs* updated.

**Acceptance**

- A manual run (`workflow_dispatch`) succeeds. The data repository gets the commit; `publish` has no `_state/`; the site still deploys.

## Comments

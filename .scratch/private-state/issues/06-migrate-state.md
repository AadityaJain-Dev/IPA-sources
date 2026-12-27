# 06: Fill the Backend from `publish`, then merge 04

Status: ready-for-human
Blocked by: 04 approved, not merged

Spec: [../spec.md](../spec.md), *Filling the Backend*

The maintainer's merge gate for step 04. Done right before 04 merges, so no daily run writes `publish/_state` in between. All of `_state` is copied, so **Variant IDs** and real-ID choices carry over exactly (roadmap decision 13). No helper script.

1. Create the private **Backend** repository (empty, branch `main`). Set the repository secret `BACKEND_REPO` (a secret, so Actions masks the name in public logs) to its `owner/name`, and the secret `BACKEND_TOKEN` to a fine-grained token for that repository only, with *Contents: Read and write*.
2. Pause the daily workflow (Actions → *Publish sources* → *Disable workflow*).
3. Copy all of `_state` into the **Backend**'s root: in this repository, `git fetch origin publish`, then `git archive origin/publish _state | tar -x --strip-components=1 -C <backend clone>`. Commit and push.
4. Merge step 04. Run the workflow once by hand (`workflow_dispatch`) and check:
   - the **Backend** gets the run's commit
   - `publish` has no `_state/`
   - the site still deploys and no **Variant ID** changed (`site/index.json` and a few Source Files compared with the run before)
5. Enable the schedule again.

## Comments

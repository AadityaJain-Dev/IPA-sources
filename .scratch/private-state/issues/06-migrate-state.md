# 06: Copy today's `_state` into the data repository

Status: ready-for-human
Blocked by: 03

Spec: [../spec.md](../spec.md)

The maintainer does this right before step 04 merges, so no daily run writes `publish/_state` in between.

1. Pause the daily workflow (Actions → *Publish sources* → *Disable workflow*).
2. Copy the latest `_state/` from `publish` into the root of `IPA-sources-data` (`git show`/`git archive` of `origin/publish:_state`, or a short script added by step 03). Commit and push.
3. Merge step 04, run the workflow once by hand, check the result, then enable the schedule again.

## Comments

# 08: Decide: rewrite `publish` history without `_state`

Status: ready-for-human
Blocked by: 04

Spec: [../spec.md](../spec.md), *Old public history*

A decision for the maintainer. Past `_state` stays readable in `publish`'s history until that branch is rewritten. Copies people already cloned can't be recalled.

If yes:
- Replace `publish` with a single fresh commit holding only `site/` and `wrangler.jsonc` (an orphan branch, then force-push). Do it right after a successful run, with the schedule paused.
- Ask GitHub support to purge cached views of the old commits if needed.

The site keeps working: Cloudflare deploys the new tip.

## Comments

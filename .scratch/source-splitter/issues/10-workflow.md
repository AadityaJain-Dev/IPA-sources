# 10 GitHub Actions workflow

Status: ready-for-agent
Type: task
Blocked by: 09

Spec: "Workflow".

## Do
- `.github/workflows/publish.yml`: daily 03:00 UTC + `workflow_dispatch`; `contents: write`; concurrency group; Node 22; `npm test`; check out/create `publish`; build; upload `repo.json` + report artifacts (14 days); commit and push if changed; report in step summary incl. repository size.

## Done when
- Workflow passes `actionlint`-style review; first manual run on GitHub succeeds (needs the user to merge and trigger).

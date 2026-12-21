# 08 index.html, index.json and run report

Status: ready-for-agent
Type: task
Blocked by: 07

Spec: "Outputs on the publish branch", "Store compatibility notes".

## Do
- `index.json` (run summary + per-**Source** records).
- Static `index.html`: table, copy buttons, checkboxes building a one-URL-per-line list, Store compatibility notes, **Unclassified** note, last update.
- Run report as Markdown (for the GitHub step summary and artifact).

## Done when
- Tests for `index.json` content; `index.html` renders without external assets and escapes all **Source**-supplied text.

# 08: "Not updated since" for broken upstreams

Status: needs-triage

Spec: [../spec.md](../spec.md), Design part 6 and decision 19. Needs the shared *Collect* step and its last-good-result store (whichever **Collector** spec is built first adds it).

## What to build

- The run report lists every **Source** whose upstream failed, with the date of its last good read.
- `index.json` gets, for each **Source** read by a **Collector**, the date of its last good read.
- The index page shows "Not updated since <date>" on a **Source** whose last good read is more than 14 days old.
- Nothing is removed or relabelled automatically. The maintainer decides on `caution` or `excludedOrigins`.
- Describe it in `docs/design.md`, and mention it in `CONTRIBUTING.md` (what happens when your **Source** breaks).

## Acceptance

- A **Source** whose feed fails for 15 days keeps its **Entries** and shows the label; the run does not fail.

## Comments

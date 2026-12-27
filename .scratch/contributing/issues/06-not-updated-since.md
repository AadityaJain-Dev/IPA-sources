# 06: "Not updated since" for broken feeds

Status: ready-for-agent
Blocked by: 01, collect-step/05

Spec: [../spec.md](../spec.md)

Test-first.

- `lastRead` per **Source** in `index.json` (`src/site.js`, filled in `src/pipeline.js`): the newest last good read across the feeds whose **Entries** land in that **Source**, from `_state/upstreams.json` (collect-step/05). A `304` counts as a good read. A **Source** read only through the **Aggregate Repo** gets `null`.
- Today's index page (`src/page/`): a small "Not updated since <date>" note under the **Source**'s name when `lastRead` is more than 14 days before `generatedAt`. Keep the change small: the website redesign is on hold (roadmap decision 23).
- `docs/design.md` (*Outputs on the `publish` branch*: the `lastRead` field and the note), and a line in `CONTRIBUTING.md` (what happens when your feed breaks).

**Acceptance**

- A **Source** whose only feed fails for 15 days keeps its **Entries**, shows the note with the date of its last good read, and the run stays green.
- A feed that answers `304` every day never gets the note.
- A **Source** with two feeds, one failing and one working, gets the working feed's date and no note.

## Comments

<!-- How to contribute: CONTRIBUTING.md (people) and CONTRIBUTING-AGENTS.md (AI agents). Never paste a private feed's URL. -->

## What this changes



## Kind

- [ ] Add a feed (one line in `feeds.json`)
- [ ] Add to a Wanted List (`wanted/`)
- [ ] Code

## Checks

- [ ] `npm test` passes (GitHub also runs `npm run test:all`, the slow tests included)
- [ ] No published identity changed (a Source's slug or identifier, `identifierPrefix`, `baseURL`, a Variant ID)
- [ ] No new npm package, or why it is needed:
- [ ] For a behaviour change: `docs/design.md` is updated

For a feed, paste the report of `npm run source:check -- <feed URL> --slug <slug>`:


Breaking for users: none

Written by an agent: yes / no

# Roadmap

What is still open. Built behaviour is in [docs/design.md](../docs/design.md); what was built or rejected is in [closed.md](closed.md); the boundary (read JSON only) is in [AGENTS.md](../AGENTS.md). How tickets work: [docs/agents/issue-tracker.md](../docs/agents/issue-tracker.md).

## Open work

| Work | State | Needs first |
| --- | --- | --- |
| [feed-collector](feed-collector/spec.md) 04: private feeds | on hold until there is one to add | |
| [feed-collector](feed-collector/spec.md) 05: the remaining feeds | ready | |
| [leave-aggregate-repo](leave-aggregate-repo/spec.md) 01, 02: read both inputs, measure coverage | ready | |
| [leave-aggregate-repo](leave-aggregate-repo/spec.md) 04: switch | maintainer | 02 |
| [ipa-reread 20](ipa-reread/issues/20-maker-patches.md): maker patches | on hold (decision 29) | |
| [website-framework](website-framework/spec.md), [website-features](website-features/spec.md), [source-categories 02](source-categories/issues/02-categories-on-the-site.md) | on hold | the website redesign discussion |
| [github-collector](github-collector/spec.md), [telegram-bridge](telegram-bridge/spec.md) (on hold), [website-bridge](website-bridge/spec.md) | separate projects, kept here until the maintainer moves them | |

## Shared files

Two agents editing one file at once will conflict. The busy ones: `src/pipeline.js`, `src/collect.js`, `src/config.js`, `src/site.js`, `src/state-files.js`, `feeds.json` and `docs/design.md` (keep each edit to its own section).

## Rules for every spec

- Each step is one pull request a reviewer can read in one sitting, test-first where code changes, with `docs/design.md` updated in the same change. A step's file says what blocks it.
- A **Source** or **Upstream** is refused only for technical or malware reasons: a download that needs a login, a CAPTCHA or a link shortener; plain HTTP; a `robots.txt` that disallows us; a feed that does not parse; confirmed malware. The maintainer may refuse anything else and says why. Tweaked and decrypted apps are not refused for that alone.
- **Never move published Entries** to another **Source**. A better name is a display-name change.

## Decisions

Numbers are cited by tickets and ADRs, so they are kept; gaps are decisions now covered by [docs/design.md](../docs/design.md). Where a spec and this list disagree, this list wins.

1. Contributors submit only an AltStore-format JSON feed. Hosting and keeping it working is the feed owner's job.
2. Public feeds are in `feeds.json`; a private one is `"private"` there, with its URL in `bridges.json` in the **Backend**, sent by email to the address on the maintainer's GitHub profile.
4. A GitHub project that publishes its own source JSON is an ordinary feed.
5. **Wanted Lists** are open to anyone's pull request and never fetched.
6. A **Bridge** is built in another repository. Once its feed is added it is an ordinary feed: no label, no separate approval.
7. Contributor pull-request checks read only public data.
20. Replaced by 29.
21. Tweak names, categories and descriptions are automatic; nothing waits on the maintainer to fill a file.
22. Source Files get one of AltStore's eight categories; the facts store and website keep Apple's original genre.
23. The website stays as it is until it is redesigned.
29. No maker-patch rule for now; every main tweak is listed.

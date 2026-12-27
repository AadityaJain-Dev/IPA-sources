# 07: Wanted Lists

Status: ready-for-agent
Blocked by: nothing

Spec: [../spec.md](../spec.md)

Test-first. The three **Wanted Lists** (roadmap decision 5), in the format of the spec's *Wanted Lists*. Nothing in this repository fetches them; **Bridges** built elsewhere read them from `main`.

- `wanted/github.json`, `wanted/telegram.json` and `wanted/websites.json`. Start them from the three Bridge specs: the repositories in [github-collector](../../github-collector/spec.md)'s table, the two wanted channels in [telegram-bridge](../../telegram-bridge/spec.md), and the Tier 1–3 sites in [website-bridge](../../website-bridge/spec.md) (never its out-of-scope sites). The maintainer decides in review on Telegram handles and on entries the **Aggregate Repo** already carries.
- `test/wanted.test.js`: each file is a JSON array of strings, in `Array.prototype.sort()` order, with no duplicates ignoring case, and each entry matches its list's pattern. A website entry with a literal `.`, `://` or `@` fails; a Telegram entry with `@` or `t.me` fails. Nothing is fetched.
- `docs/design.md`: a short *Wanted Lists* section (what each list holds, its format, that the build never reads them). README's *Repository layout*: one line for `wanted/`.
- No guide or issue form yet: 01 adds them, and is blocked by this step.

**Acceptance**

- `npm test` passes with the three files; each bad entry above, added in a test fixture, makes the format test fail with the file and the entry named.
- `wanted/websites.json` holds no string a browser or Markdown renderer would turn into a link.
- No code under `src/` reads `wanted/` (a test greps `src/` for it).

## Comments

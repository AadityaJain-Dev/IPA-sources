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

### 2026-12-28: sources found earlier that no spec carries yet

From [docs/other-sources.md](../../../docs/other-sources.md). Add these as well, so they are not lost:

- `wanted/websites.json`: `ipalibrary(dot)me`, `appdb(dot)to` and `blatants(dot)fyi`. All three are tweaked-app libraries with no feed. IPALibrary and AppDB builds reach us only when Neoncat or swaggyP36000 repackage them (108 and 568 Entries credit them); Blatant's reaches us through its Telegram channel. None has been probed for a tier yet: the website Bridge's Tier 3 investigation covers them.
- `wanted/telegram.json`: `iOSAppsFree` and `melonipas` (MelonsIPAs; the handle is `melonipas`).
- Never add the website Bridge's out-of-scope sites: 4PDA, PlatinMods, iosBoom and Legacy Store.
- ShrubLibrary and TrollApps' external-repo list are lists of feeds, not sites with IPAs. They are not Wanted List entries: a person reads them for feeds to add to `feeds.json`.
- Feeds go to `feeds.json`, not to a Wanted List: driftywinds is in [feed-collector 03](../../feed-collector/issues/03-gap-feeds.md), and the iTorrent feed is noted there too.

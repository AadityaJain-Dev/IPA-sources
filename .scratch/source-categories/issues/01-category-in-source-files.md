# 01: Category from the IPA's genre or the Entry

Status: ready-for-agent
Blocked by: ipa-reread/11 (the `appStore` fields; real genres arrive with ipa-reread/17)

Spec: [../spec.md](../spec.md)

Test-first.

- One table maps App Store `genreId` (and the English `genre` name, when there is no ID) to the eight Store categories, exactly as in the spec. Each row has a test. Game subgenres 7001–7019 count as `games`, and an unknown ID is `other`.
- **No genre**: a version 1 record, `appStore: null` and `genreId: null` all mean "no genre" (roadmap decision 18). The next step of the order then applies.
- `src/pipeline.js` builds a map of real bundle ID → newest genre from the facts store, once per run, before the **Source Files** loop. It passes the map to `buildSourceFile` through its context. `buildSourceFile` sees only one **Source**'s apps (`src/source-file.js` ~342–347), so the lookup across **Sources** must come from outside.
- `src/source-file.js` decides each app's `category` in the spec's order:
  1. the newest build of the **Variant** with a genre
  2. the newest genre of the same **App** across all **Sources**, from the map (same real bundle ID)
  3. the **Entry**'s own `category` through the alias rule
  4. nothing
- Today's pass-through (`src/source-file.js` ~232, any string is copied) goes.
- An **Entry** `category` that maps to nothing is dropped and listed in the run report as an unknown category, with its count.
- `validateApp` rejects a `category` that is not one of the eight lowercase strings.
- Only the **Source Files** get the eight categories. The facts store keeps Apple's original `genre` and `subgenres` unchanged (roadmap decision 22).
- Update `docs/design.md`:
  - *Source File format*: rewrite the two `category` bullets (~238 "copied unchanged" and ~239 "always one of eight") into one bullet with the order above
  - *Validation*: the `category` check
  - the run-report list: unknown categories

**Acceptance**

- `npm test` passes, with tests for:
  - each table row, a game subgenre, an unknown `genreId`, and a `genre` name without an ID
  - a version 1 record, `appStore: null` and `genreId: null`, each treated as no genre
  - a **Variant** with no genre whose **App** has a genre in another **Source**: it gets that category
  - an **Entry** alias (`Game` → `games`), and an unknown **Entry** category dropped and counted
  - `validateApp` rejecting `"Photo & Video"` and a number
- On a trial build (`npm run build -- --out .cache/trial --budget 0`), every `category` written is one of the eight values, and an app without a genre or a usable **Entry** category has no `category`.
- `docs/design.md` has one `category` bullet.

## Comments

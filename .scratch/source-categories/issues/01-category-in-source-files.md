# 01: Category from the IPA's genre or the Entry

Status: needs-triage
Blocked by: the IPA re-read that stores `genreId` and `genre` in each facts record (no spec yet)

Spec: [../spec.md](../spec.md)

Test-first.

- One table maps App Store `genreId` (and the English `genre` name, when there is no ID) to the eight Store categories, as in the spec. Each row has a test. Game subgenres 7001–7019 count as `games`, and an unknown ID is `other`.
- `src/source-file.js` decides each app's `category` in the spec's order: the newest build of the **Variant** with a genre, then the newest build of any **Variant** of the same **App**, then the **Entry**'s own `category` through the alias rule, then nothing.
- An **Entry** `category` that maps to nothing is dropped and listed in the run report as an unknown category, with its count.
- `validateApp` rejects a `category` that is not one of the eight lowercase strings.
- Update `docs/design.md` (*Source File format*: the `category` bullet, and *Validation*) and the run-report list.

**Acceptance**

- `npm test` passes.
- On a trial build (`npm run build -- --out .cache/trial --budget 0`), every `category` written is one of the eight values, and an app without a genre or a usable **Entry** category has no `category`.

## Comments

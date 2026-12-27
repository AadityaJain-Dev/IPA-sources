# 02: App Store screenshots in Source Files

Status: ready-for-agent
Blocked by: 01

Spec: [../spec.md](../spec.md), *Decisions* (screenshots)

Test-first. An app whose newest **Entry** has no screenshots gets the iPhone screenshots of its real bundle ID's App Store record.

- `src/pipeline.js` passes a map of real bundle ID → `screenshotUrls` (records that are found, not `missing`) to `buildSourceFile` through its context, as source-categories 01 does for genres.
- `src/source-file.js`: when `cleanScreenshots(entry)` gives nothing, use the record's URLs, each through `cleanURL`, at most 10: `screenshots: { iphone: [<url>, …] }` and `screenshotURLs: [<url>, …]`, the shape *Source File format* already writes. An **Entry**'s own screenshots always win.
- The real bundle ID is the newest build's, from its IPA facts. An unverified app has none, so it gets no screenshots.
- `validateApp` already checks the shape; the existing screenshot checks must pass unchanged.
- `docs/design.md` *Source File format*: the `screenshots` bullet says where Apple's come in. `docs/store-compatibility.md` needs no change.

**Acceptance**

- Tests: an **Entry** with screenshots keeps them; one without gets the record's; a `missing` record and an unverified app give none; a bad URL in a record is dropped; at most 10.
- A trial build (`npm run build -- --out .cache/trial --budget 0`) with a fixture store writes no iPad screenshots and passes validation.

Breaking for users: none. Screenshots are added to apps that had none.

## Comments

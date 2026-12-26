# 11: Run the re-read and upload it

Status: ready-for-human
Blocked by: 04, 05, 06, 07, 08, 09, 10, and `_state` moved to the private data repository (separate spec)

Spec: [../spec.md](../spec.md), *Facts version and the re-read*

The maintainer runs this locally, like the first seed.

- `npm run seed` until no record is below the current version (the report says how many are left), then `npm run seed:upload`.
- Post the seed report's headline numbers under *Comments* in [../spec.md](../spec.md):
  - how many builds have `appStore` and how many **Apps** that covers
  - settings bundles found
  - distinct tweak files
  - `main` unread
  - icon count and size
- Then decide the parked items with real data: frameworks, bundles or `loads` in the **Fingerprint**; framework `Info.plist` reads; the unmodified-build comparison.

## Comments

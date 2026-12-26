# 17: Run the re-read and upload it

Status: ready-for-human
Blocked by: 10, 11, 13, 14, 15, 16, private-state/04

Spec: [../spec.md](../spec.md), *Facts version and the re-read*

The maintainer runs this locally, like the first seed, and only once `_state` lives in the private data repository (`private-state/04`), so none of this data is ever public.

- `npm run seed` until no record is below the current version, then `npm run seed:upload`.
- Post the headline numbers under *Comments* in [../spec.md](../spec.md):
  - builds with `appStore`, and the **Apps** covered
  - settings bundles
  - distinct tweak files
  - `main` unread
  - icon count and size
- Then decide the parked items: frameworks, bundles or `loads` in the **Fingerprint**; framework `Info.plist` reads; the unmodified-build comparison.

## Comments

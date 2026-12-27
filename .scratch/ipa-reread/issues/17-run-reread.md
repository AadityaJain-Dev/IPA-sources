# 17: Run the re-read and upload it

Status: ready-for-human
Blocked by: 10, 11, 13, 14, 15, 16, private-state/04

Spec: [../spec.md](../spec.md), *Facts version and the re-read*

The maintainer runs this locally, like the first seed, and only once `_state` lives in the **Backend** ([private-state/04](../../private-state/issues/04-workflow-switch.md), merged after private-state/06 filled it from `publish`), so none of this data is ever public.

- Check `FACTS_VERSION` is 2 (steps 10 and 11 both landed).
- `npm run seed` until no record is below the current version, then `npm run seed:upload`.
- Post the headline numbers under *Comments* in [../spec.md](../spec.md):
  - builds with `appStore`, and the **Apps** covered
  - settings bundles
  - distinct tweak files
  - `main` unread
  - icon count and size
- Say what `blatantspatch` is, from its tweak file's strings and `loads` (moved here from step 13).
- Once step 20 is in, review its maker-patch list and add any corrections to `tweak-overrides.json`.
- Then decide the parked items: frameworks, bundles or `loads` in the **Fingerprint**; framework `Info.plist` reads; the unmodified-build comparison.

## Comments

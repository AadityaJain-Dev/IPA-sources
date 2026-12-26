# 03: Data repository sync module

Status: ready-for-agent
Blocked by: nothing

Spec: [../spec.md](../spec.md), *Concurrent writers*

Test-first. A module, `src/data-repo.js`, built on the git runner pattern of `src/seed-upload.js`.

- `pullState({ remoteURL, dir })`: clone or fetch into `dir`, with a 30 s timeout per git call.
- `pushState({ dir, message })`:
  - commit only if something changed
  - push, and on rejection fetch and merge by record (facts: `pickRecord`; `variants.json`: union, existing pins win; pass stores: union, newer wins), then retry up to 3 times
  - fail loudly if it still can't push
- The remote URL and credentials come from the caller (the workflow's token, or the user's own git login). The token never appears in logs or error messages.

**Acceptance**

- Tests with local bare repositories cover: first clone, nothing to commit, a clean push, a rejected push merged and retried, a `variants.json` merge that keeps both writers' new **Variants** and never changes an existing pin, and a redacted token in errors.

## Comments

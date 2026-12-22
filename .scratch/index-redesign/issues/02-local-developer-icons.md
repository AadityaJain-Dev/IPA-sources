# 02 Publish Developer Source icons locally

Status: ready-for-agent
Type: task
Blocked by: none

Spec: [../spec.md](../spec.md), "Icons".

## Do
- The build downloads Developer Source avatars, caches them between runs under `_state/`, refreshes them about weekly and publishes them in `site/icons/`, falling back as the spec says.
- A Developer Source's `iconURL` points at the published copy.
- Treat downloaded images as untrusted data: accept only real PNG or JPEG of a sensible size, and stay polite to the host.
- Update `.scratch/source-splitter/spec.md` ("Source icons", outputs) to match.

## Done when
- `npm test` passes, with tests that use a fake `fetch` (no network in tests).

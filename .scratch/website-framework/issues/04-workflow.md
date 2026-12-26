# 04: Build the site with Astro in the workflow

Status: ready-for-agent
Blocked by: 02, 03

Spec: [../spec.md](../spec.md)

- `.github/workflows/publish.yml` builds the Astro site as part of the build and runs step 03's checks before publishing.
- `docs/design.md` *Workflow* and *Outputs* updated.
- Touches `publish.yml`, as does private-state/04 (see the roadmap's shared-files table).

**Acceptance**

- A manual run deploys the Astro-built index page. The Source Files are unchanged.

## Comments

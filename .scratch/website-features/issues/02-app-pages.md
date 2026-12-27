# 02: App pages

On hold (2026-12-27): the website stays as it is until the IPA re-read and the move to the Backend are done; then it is redesigned. See roadmap decision 23.

Status: needs-triage
Blocked by: 01, website-framework/02

Spec: [../spec.md](../spec.md), *App pages*

- Build `/apps/<real bundle ID>/` for every **App**. Whether a prototype for the maintainer's OK comes first is to be discussed with the redesign.
- Shows:
  - every **Source** and **Variant**, with versions
  - minimum iOS, tweaks and features
  - App Store name, developer, genre and icon where known
  - "newer version in Source X" from the dates
- Links to each **Source File**, the tweak pages and the developer page.
- Uses the shared layout and passes the output checks.

**Acceptance**

- Pages are built for every **App**, and the output checks pass.

## Comments

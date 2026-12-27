# 03: Security policy and output checks

On hold (2026-12-27): the website stays as it is until the IPA re-read and the move to the Backend are done; then it is redesigned. See roadmap decision 23.

Status: needs-triage
Blocked by: 01

Spec: [../spec.md](../spec.md)

A `node:test` suite over the built site folder:

- every HTML file has the `<meta>` Content-Security-Policy
- no inline `<script>` content, no `style=` attributes, no `<style>` blocks
- every `src`, `<link>` and `<script>` points to the same site; an `<a href>` may be any `https` URL
- every asset a page references exists

Configure Astro so the checks pass (no inlined styles or scripts).

**Acceptance**

- The suite fails on a fixture page with an inline script, and passes on the scaffold.

## Comments

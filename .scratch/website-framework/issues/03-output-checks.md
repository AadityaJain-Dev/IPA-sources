# 03: Security policy and output checks

Status: ready-for-agent
Blocked by: 01

Spec: [../spec.md](../spec.md)

A `node:test` suite over the built site folder:

- every HTML file has the `<meta>` Content-Security-Policy
- no inline `<script>` content, no `style=` attributes, no `<style>` blocks
- no URL to another site in `src` or `href` (except links people click, if any are allowed)
- every asset a page references exists

Configure Astro so the checks pass (no inlined styles or scripts).

**Acceptance**

- The suite fails on a fixture page with an inline script, and passes on the scaffold.

## Comments

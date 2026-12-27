# 01: The adapter frame, helpers and politeness

Status: ready-for-human
Blocked by: IPA-sources contributing/07

Spec: [../spec.md](../spec.md)

- Read IPA-sources' `wanted/websites.json` and turn each entry back into a host and path; skip and log a site without an adapter.
- `ctx` and its helpers, `robots.txt` handling, bot-check detection, fixture tests from saved pages.

**Acceptance**

- `www(dot)example(dot)com/apps` becomes `https://www.example.com/apps`.
- A disallowed path and a bot-check page each stop the adapter with a report line.

## Comments

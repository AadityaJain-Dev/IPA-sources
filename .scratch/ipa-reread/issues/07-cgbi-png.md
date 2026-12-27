# 07: Apple's altered PNG to a standard PNG

Status: ready-for-agent
Blocked by: nothing

Spec: [../spec.md](../spec.md), *Separate passes*, app icons

A pure module, `src/cgbi.js`, test-first, using `zlib` only. Step 16 wires it in.

- `toStandardPNG(buffer)`: a standard PNG is returned as is. A CgBI PNG:
  - drop the `CgBI` chunk
  - inflate the raw-deflate `IDAT` data
  - unfilter rows
  - swap BGRA to RGBA and un-premultiply alpha
  - re-filter (filter 0 is fine), deflate with a zlib header, and write fresh CRCs
- Caps on width, height and output size. Anything else returns `null`.
- `docs/design.md` *Code and tests* lists the module.

**Acceptance**

- Tests with a tiny hand-made CgBI fixture (2×2), a standard PNG, a truncated file and an oversized header.

## Comments

# 05: Mach-O parser

Status: ready-for-agent
Blocked by: nothing

Spec: [../spec.md](../spec.md), *Small extra reads per IPA*

A pure module, `src/macho.js`, test-first. No network or reader change: step 10 wires it in, and step 13 reuses it for tweak dylibs.

- Input: a capped buffer that may be truncated. Output: `{ loads, installName, encrypted, minOS }`, or `{ unread: reason }`.
- Parse:
  - the fat header (pick the arm64 slice, else the first), and report the slice offset so the caller knows how far to read
  - the 64-bit and 32-bit Mach-O header
  - `LC_LOAD_DYLIB`, `LC_LOAD_WEAK_DYLIB`, `LC_REEXPORT_DYLIB` and `LC_LAZY_LOAD_DYLIB`
  - `LC_ID_DYLIB` → `installName`
  - `LC_ENCRYPTION_INFO(_64)` → `encrypted`
  - `LC_BUILD_VERSION` or `LC_VERSION_MIN_IPHONEOS` → `minOS`
- `loads` leaves out `/System/`, `/usr/lib/` and `libswift*`.
- Every count, size and offset is checked against the buffer and capped. Bad input gives `unread`, never an exception.
- `docs/design.md` *Code and tests* lists the module.

**Acceptance**

- Tests with small built buffers cover: thin and fat, an encrypted and an unencrypted binary, each version command, truncated load commands, absurd counts and sizes.

## Comments

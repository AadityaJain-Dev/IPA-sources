# 05: Read the start of the main program

Status: ready-for-agent
Blocked by: 02, 04

Spec: [../spec.md](../spec.md), *Small extra reads per IPA*

Test-first. A new module, `src/macho.js`, parses a capped buffer; `src/ipa-reader.js` fetches it.

- Find `Payload/*.app/<executable>` in the file list, read its local header plus up to a cap of compressed bytes (set from step 02's numbers), and inflate with `Z_SYNC_FLUSH` until the load commands are complete or the cap is hit.
- Parse:
  - the fat header (pick the arm64 slice, else the first)
  - the Mach-O header
  - `LC_LOAD_DYLIB`, `LC_LOAD_WEAK_DYLIB`, `LC_REEXPORT_DYLIB` and `LC_LAZY_LOAD_DYLIB`
  - `LC_ENCRYPTION_INFO(_64)` → `encrypted`
  - `LC_BUILD_VERSION` or `LC_VERSION_MIN_IPHONEOS` → `minOS`
- Keep `main: { loads, encrypted, minOS }`, with `loads` leaving out `/System/`, `/usr/lib/` and `libswift*`. When it cannot be read, keep `main: { unread: "<reason>" }`. That is never a failed record.
- A host trouble error behaves as for any other request (back off the host, retry the IPA).

**Acceptance**

- Tests with small built Mach-O buffers: thin and fat, 64-bit, encrypted and not, each version command, truncated load commands, absurd counts and sizes (capped, no throw beyond `unread`).

## Comments

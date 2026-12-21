# 04 Zip central-directory and plist readers

Status: ready-for-agent
Type: task
Blocked by: 01

Spec: "IPA inspection" steps 2–4. ADR-0003.

## Do
- `src/zip.js`: from a tail buffer, find EOCD / ZIP64 EOCD, return central directory offset and size; parse central directory entries (name, method, sizes, local header offset); extract a local file's data from a buffer and inflate (method 8) or copy (method 0).
- `src/plist.js`: parse XML plists and binary plists (`bplist00`) into JS values. No dependencies.
- `src/ipa-contents.js`: from a file list, derive app folder, extensions (`PlugIns/` and `Extensions/` `.appex`), injected libraries (`*.dylib` at app root or `Frameworks/`, excluding `libswift*`).

## Done when
- Tests with tiny generated fixtures: normal zip, ZIP64, stored and deflated entries, XML and binary plist (dicts, arrays, ints, strings, bools), file-list derivation.

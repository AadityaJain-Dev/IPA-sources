# 02: Sample: measure what IPAs contain

Status: ready-for-agent
Blocked by: nothing

Spec: [../spec.md](../spec.md), *Risks*

A throwaway script (under `scripts/`, not in the pipeline) reads the zip file lists of about 50 IPAs from the facts store, chosen across **Sources**, with tweaked builds weighted up. It uses the existing range reads (tail + central directory only), the normal User-Agent, and one request at a time per host. It writes `.cache/sample-report.md` and posts the summary under *Comments* in [../spec.md](../spec.md).

Measure:

- builds with `Frameworks/*.framework` that look like tweaks (not common SDKs), and builds with `.dylib` files outside the two folders read today
- builds with a `*.bundle` holding a `Root.plist`, and with English `.strings` in it
- builds with `iTunesMetadata.plist` at the root
- builds whose `Info.plist` names icon files that exist as loose PNGs, against icons only in `Assets.car`
- main program: compression method, compressed size, and (for a handful, by reading its first 256 KB) whether it is fat and where the arm64 slice starts
- distinct tweak files by (CRC32, size) against total tweak files, and their sizes, to estimate the step 07 download total
- the extra size version 2 records would add to `_state/ipa-facts.jsonl`, and the size of the icons

**Acceptance**

- The report gives each number above, and an estimate of the full re-read's extra requests and bytes.
- Spec decisions the numbers change (for example icon storage, the fat-binary cap) are noted in *Comments*.

## Comments

# 02: Sample: measure what IPAs contain

Status: ready-for-agent
Blocked by: nothing

Spec: [../spec.md](../spec.md), *Risks*

**Runs before [private-state/04](../../private-state/issues/04-workflow-switch.md) merges.** It needs the network and a readable facts store: read it from the public branch (`git show origin/publish:_state/ipa-facts.jsonl`), which loses `_state` once 04 lands. Agents run locally with network, so this stays ready-for-agent.

A throwaway script (under `scripts/`, not in the pipeline) reads about 50 IPAs from the facts store, chosen across **Sources**, with tweaked builds weighted up. It uses the normal User-Agent and one request at a time per host. Per IPA it reads:

- the tail and the central directory (as today)
- `Info.plist`, for the icon file names
- for a handful, the first 256 KB of the main program

It writes `.cache/sample-report.md` and posts the summary under *Comments* in [../spec.md](../spec.md). Nothing from `iTunesMetadata.plist` beyond its presence goes into the report.

Measure:

- builds with `Frameworks/*.framework` that look like tweaks (not common SDKs), and builds with `.dylib` files outside the two folders read today
- builds with a `*.bundle` holding a `Root.plist`, and with English `.strings` in it
- builds with `iTunesMetadata.plist` at the root
- builds whose `Info.plist` names icon files that exist as loose PNGs, against icons only in `Assets.car`
- main program: compression method, compressed size, and (for the handful) whether it is fat and where the arm64 slice starts
- distinct tweak files by (CRC32, size) against total tweak files, and their sizes, to estimate the step 13 download total
- tweak file names seen with many different (CRC32, size) across many **Apps**, to check step 20's maker-patch threshold
- the extra size version 2 records would add to `_state/ipa-facts.jsonl`, and the size of the icons

**Acceptance**

- The report gives each number above, and an estimate of the full re-read's extra requests and bytes.
- Spec decisions the numbers change (for example icon storage, the fat-binary cap, the maker-patch threshold) are noted in *Comments*.

## Comments

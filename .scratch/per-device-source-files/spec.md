# Per-device Source Files (iPhone / iPad / other)

Status: needs-triage

Parked idea, decided 2026-12-22: for now every **Source File** keeps all builds together, whatever device they support.

## Idea

Each IPA's `Info.plist` (read with a small partial download, see the main pipeline) gives `UIDeviceFamily` (1 = iPhone, 2 = iPad, 3 = Apple TV, …). With that we could publish, per **Source**:

- `sources/<slug>.json`: everything (as today)
- `sources/iphone/<slug>.json`: only builds that support iPhone
- possibly `sources/ipad/<slug>.json`

so iPhone-only users get smaller, cleaner files.

## Already covered

Builds whose `UIDeviceFamily` lacks iPhone are labelled in their name ("(iPad)", "(Apple TV)") and carry "⚠ Not made for iPhone" in their **Facts Summary**. What remains open is only whether to also publish separate files.

## Why parked

- Expected to affect very few **Entries**: most IPAs are universal (iPhone + iPad). Today's text scan found only ~16 mentions of tvOS and ~66 of iPad in names/descriptions.
- Worth deciding once real device-family numbers exist from the first full IPA read (`npm run seed`, not run yet): count the records in `_state/ipa-facts.jsonl` whose `deviceFamilies` lacks `iphone`.

## To decide later

- Is the count of non-iPhone builds large enough to justify extra files?
- Separate files vs a `config.json` switch (`iphoneOnly`) for a personal fork.
- How the index page presents the extra files.

## Comments

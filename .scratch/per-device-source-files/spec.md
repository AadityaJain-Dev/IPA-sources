# Per-device Source Files (iPhone / iPad / other)

Status: needs-triage

Parked idea, decided 2026-12-22: for now every **Source File** keeps all builds together, whatever device they support.

## Idea

Each IPA's `Info.plist` (read with a small partial download, see the main pipeline) gives `UIDeviceFamily` (1 = iPhone, 2 = iPad, 3 = Apple TV, …). With that we could publish, per **Source**:

- `sources/<slug>.json`: everything (as today)
- `sources/iphone/<slug>.json`: only builds that support iPhone
- possibly `sources/ipad/<slug>.json`

so iPhone-only users get smaller, cleaner files.

## Why parked

- Expected to affect very few **Entries**: most IPAs are universal (iPhone + iPad). Today's text scan found only ~16 mentions of tvOS and ~66 of iPad in names/descriptions.
- Worth deciding once real device-family numbers exist from the first full IPA read.

## To decide later

- Is the count of non-iPhone builds large enough to justify extra files?
- Separate files vs a `config.json` switch (`iphoneOnly`) for a personal fork.
- How the index page presents the extra files.

## Comments

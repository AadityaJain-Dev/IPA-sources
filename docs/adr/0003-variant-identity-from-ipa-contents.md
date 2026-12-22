# Identify Variants from what is inside the IPA, read with partial downloads

To pin **Variant IDs** (ADR-0002) we must reliably tell whether two **Entries** are the same tweak. Names can't be trusted. They change between releases, they pack in versions, builders and iOS levels, and they hide **Build Markers**: @ipavault names a no-plugins Spotify build just "Spotify". So a **Variant** is decided by the IPA's **Fingerprint**: its injected tweak libraries (minus a list of generic sideload helpers) and whether it has app extensions.

An IPA is a zip with its file list at the end. HTTP range requests read only that list and the small `Info.plist`: about 0.4 MB and 2 s per IPA, against 13 MB–2.5 GB for a full download. This worked on 40 of 40 random **Entries** across GitHub, fastsign.dev, TubeVault, cypwn and AltStore's CDN. Results are saved per download URL, so each IPA is read once.

## Considered Options

- **Name rules** (versions and markers stripped): rejected as unreliable.
- **Exact names only**: never merges two tweaks, but splits every release whose name carries a version, and still merges hidden no-plugins builds.
- **Manual curation**: reliable but too much ongoing work. It is kept only as `variantOverrides` for rare fixes.

## Consequences

- The first full read (~16,000 IPAs, ~6.5 GB, ~1 h) runs once on a local machine (`npm run seed`). GitHub Actions then reads at most 1,000 new IPAs a day. This keeps clear of the Actions terms' unquantified "burden"/"excessive usage" clause. (Note, 2026-12-22: the real first read took about 9 hours over two computers; see [docs/aggregate-repo.md](../aggregate-repo.md).)
- Reading must be resumable and polite. Results are saved per IPA as they arrive, backoff applies per host, and the run stops cleanly when offline.
- Until an IPA is read, its **Entry** is grouped by exact name with a provisional ID.
- The same reads give the real bundle ID, minimum iOS, supported devices and size. These override the JSON and feed the **Facts Summary**.
- A tweak that adds or renames a library splits into a new **Variant**. That is the safe direction: a wrong merge could serve a different tweak as an "update".

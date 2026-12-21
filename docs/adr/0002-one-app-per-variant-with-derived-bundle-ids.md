# Publish each Variant as its own app with a derived, pinned bundle ID

A **Source** often lists several different tweaks of one original app under the same bundle ID. TubeVault, for example, has about 100 YouTube **Entries**: YTPlus, YTKACE, YouMod, Cercube and more. The AltSource rule is one app per bundle ID per source, and **Stores** enforce it in different ways:

- AltStore rejects the whole source.
- SideStore and BariStore keep only the first app.
- Feather's update check compares every tweak with the first one.

We publish each **Variant** as its own app with its own **Variant ID**, `<real ID>.<tweak>[-<maker>]`. One **Variant** per **App** keeps the real ID: the one with the most **Entries** when the **App** is first seen. Every **Variant ID** is computed once, stored in a registry (`_state/variants.json`) and never changes. Feather, SideStore and BariStore remember the JSON bundle ID at install time to find updates, so changing an ID later would silently cut installed copies off from updates.

## Considered Options

- **Group by bundle ID only (one app, versions mixed across tweaks)**: rejected. AltStore, SideStore and BariStore could then install only the newest tweak, and people choose tweaks for their features.
- **Two files per Source** (a Feather-friendly "browse" file and an AltStore-safe "latest" file): rejected as confusing. Once IDs are derived, one file works in every **Store**.
- **Keep only the newest tweak per bundle ID**: rejected, because it loses apps.

## Consequences

- The JSON ID is not used for signing in Feather, Ksign or BariStore; they sign with the IPA's own ID. Derived IDs install there, Variants can sit side by side, and updates are tracked per **Variant**.
- SideStore installs derived-ID **Variants** only if the user turns off "Bundle Identifier Check". AltStore can't install them at all: it hard-fails when the IPA's ID differs from the source's. The real-ID **Variant** always installs.
- IDs are lowercase so they never end in "Beta", which Feather, Ksign and BariStore treat as a beta marker.

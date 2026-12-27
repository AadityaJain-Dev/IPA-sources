# Store fields: tint colours and Source descriptions

Status: ready-for-agent

Written 2026-12-28, after comparing our **Source Files** with the JSON BariStore publishes for its own apps. Vocabulary: [GLOSSARY.md](../../GLOSSARY.md). How Stores read these fields: [docs/store-compatibility.md](../../docs/store-compatibility.md), *Dates, colours and screenshots*.

## What is true today (publish branch, 2026-12-28)

- 448 **Source Files**, 4,744 apps. Every app's `tintColor` is `000000`, copied from its **Entry**: the **Aggregate Repo** writes black for every app. AltStore and SideStore colour an app's buttons and banner with it, so every app looks the same, and black is hard to see in dark mode.
- A **Source File** has `name`, `identifier`, `subtitle` (the kind of **Source**), `sourceURL`, `iconURL`, `website`, `META` and `news`. It has no `description` and no `tintColor`, which AltStore shows on a source's page.
- Category and screenshots are covered elsewhere: [source-categories 01](../source-categories/issues/01-category-in-source-files.md) and [app-store-lookup 02](../app-store-lookup/issues/02-screenshots.md).
- Not possible, recorded in [closed.md](../closed.md): `sha256`, `releaseChannels`, `featuredApps`.

## Decisions (maintainer, 2026-12-28)

- **An app's tint comes from its own icon.** The **Entry**'s `tintColor` is kept when it is anything other than `000000` (a feed that chose a colour). Otherwise the colour is worked out from the app icon the icon pass stored for the newest build's **Variant** (shared-bundle-ids 01 keys icons by **Fingerprint**). With no stored icon, `000000` stays.
- **Working out the colour** needs no download and no package: decode the stored PNG with the PNG reading in `src/cgbi.js`, skip transparent pixels, and take the most common strong colour (enough saturation, neither near-white nor near-black). An icon with no strong colour takes the average of its opaque pixels. Then darken it until white text on it has a contrast of at least 3:1, because AltStore writes white on the tint. Written as six hex digits, as today.
- **Computed once per icon file.** The colour is kept in the icon's record in `app-icons.json` and worked out again only when the file changes. Records from before this step get one on the next run, from the files already in the **Backend**.
- **A Source's tint** comes from its Source Icon the same way, when the icon is a PNG or a generated tile (whose colour is known). A JPEG Source Icon gives none: decoding JPEG would need a package or a lot of code, and no `tintColor` is safe in every Store.
- **A Source's description** is written by the build, never by hand (no field for maintainers to fill): what the **Source** is, how many apps it has, that every build is checked from its IPA, and where it comes from. For example: "Apps from AppTesters IPA Repo, a repository: 1,111 apps, each build checked from its IPA. Updated daily by ipa-sources.aadityajain.dev from Alan's Gigantic Repo and feeds."

## Tickets

| # | Ticket | Blocked by | Status |
| --- | --- | --- | --- |
| 01 | [An app's tint from its icon](issues/01-app-tint.md) | shared-bundle-ids 01 | ready-for-agent |
| 02 | [A Source's description and tint](issues/02-source-description-tint.md) | 01 (shares the colour code) | ready-for-agent |

Breaking for users: none. Both fill fields that are empty or always black.

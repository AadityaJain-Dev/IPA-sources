# Source categories: one App Store category per app, in every Store and on the site

Status: needs-triage

Written 2026-12-27. Part of the [roadmap](../roadmap.md). Vocabulary: [GLOSSARY.md](../../GLOSSARY.md). How each Store reads `category`: [docs/store-compatibility.md](../../docs/store-compatibility.md), "`category` and `appPermissions` across Stores".

## Goal

Every app in a **Source File** carries a `category` that each **Store** puts on the right shelf, and the site uses the same categories. The category comes from the App Store genre inside the IPA, so it is a fact about the app, not a guess.

## What is true today

- `src/source-file.js` copies an **Entry**'s own `category` unchanged (`text(entry.category)`). In the **Aggregate Repo** only FastSign's own app has one ([docs/aggregate-repo.md](../../docs/aggregate-repo.md)), and no published app has a `category` today.
- The facts store has no genre. A planned one-time IPA re-read will read `iTunesMetadata.plist` (official name, developer, genre) and each app's `NS*UsageDescription` keys. This spec needs the genre from that re-read. It has no spec in `.scratch/` yet.
- Many decrypted IPAs have no `iTunesMetadata.plist`, so some apps will have no genre even after the re-read.

## What the Stores accept (from the survey)

- **AltStore Classic and SideStore** require `category` to be a **string**: any other type fails the whole source. They lowercase it and know exactly eight values: `developer`, `entertainment`, `games`, `lifestyle`, `photo-video`, `social`, `utilities`, `other`. A missing or unknown value is shown under **Other**, and is never fatal. Categories are shown as a shelf of tiles and as a filter.
- **Feather and Ksign** require a string, accept any value, and show it as a "Category" row, `capitalized` (`photo-video` shows as "Photo-Video"). They do not group by it.
- **BariStore** accepts anything (a wrong type reads as empty), knows the same eight values plus its own `stores`, and shows anything else under Other, on a shelf per category.
- **FlareStore, ESign and Scarlet** are closed source. Their handling is unknown. A plain string from AltStore's list is the least surprising value for them.

**Safe in every Store: exactly one of the eight lowercase strings above, or no `category` at all.** `stores` is BariStore-only and is never written.

## Design

### The category of an app

Decided per published app (**Variant**), in this order:

1. **The IPA's genre**: the `genreId` from `iTunesMetadata.plist` of the newest build of the **Variant** that has one, mapped by the table below. When no build of this **Variant** has one, take the newest build of any **Variant** of the same **App** (the same real bundle ID): a tweak does not change what an app is. The genre is a fact from the IPA, and the IPA's facts win.
2. **The Entry's own `category`**, when it maps onto the eight values by the alias rule below.
3. **Nothing**: write no `category`. AltStore, SideStore and BariStore then show the app under Other, the same as an explicit `other`, and Feather and Ksign show no Category row instead of "Other". `other` is written only when a genre maps to it.

`category` is always a lowercase string from the eight values. A value that maps to none of them is never passed through, so the same app is never on a shelf in one Store and shown raw in another.

### App Store genres to Store categories

Mapped by the numeric `genreId` (it does not change with the store's language), falling back to the English `genre` name when there is no ID. The primary genres are Apple's App Store genre IDs. Game subgenres (`7001`–`7019`) count as Games.

| Store category | App Store genres (`genreId`) |
|---|---|
| `games` | Games (6014) and every game subgenre (7001–7019) |
| `photo-video` | Photo & Video (6008), Graphics & Design (6027) |
| `social` | Social Networking (6005) |
| `developer` | Developer Tools (6026) |
| `entertainment` | Entertainment (6016), Music (6011), Books (6018), News (6009), Magazines & Newspapers (6021) |
| `lifestyle` | Lifestyle (6012), Health & Fitness (6013), Medical (6020), Food & Drink (6023), Shopping (6024), Travel (6003), Sports (6004) |
| `utilities` | Utilities (6002), Productivity (6007), Business (6000), Finance (6015), Weather (6001), Reference (6006), Navigation (6010), Education (6017), Catalogs (6022) |
| `other` | Stickers (6025), and any other `genreId` |

The table lives in one place in the code, with a test per row. The maintainer should confirm the rows that are judgment calls before step 01 is built: News, Books, Finance, Education, Travel and Sports could each go to another category.

### An Entry's own `category`

- Trim and lowercase it. Then it must equal one of the eight values, or one of these aliases: `game` → `games`; `photo & video`, `photo and video`, `photo` and `video` → `photo-video`; `utility` and `tools` → `utilities`; `social networking` → `social`; `developer tools` → `developer`. Anything else, such as "Tweaked" or "Emulators", is dropped and counted in the run report as an unknown category.
- It is used only when no build of the **App** has a genre.

### The facts store

- The re-read adds `genreId` (a number) and `genre` (a string) from `iTunesMetadata.plist` to each IPA's record, or `null` for both when the file is missing or has no genre. This spec only reads them. Reading the plist is the re-read's job.
- A record without these fields (read before the re-read) means "not known yet", not "no genre".

### The website

- `index.json` gets, per **Source**, `categories`: the number of published apps in each of the eight categories, with uncategorized apps counted under `other`.
- `index.html` gets a category filter next to the type filter, using AltStore's names ("Photo & Video", "Developer"…). It shows the **Sources** that have at least one app in any chosen category. It is kept in the URL hash like the other filters. Each row shows its two largest categories, leaving out `other`.
- The page uses the same eight values and the same names as the Stores, from the same table in the code.

## Non-goals

- No new **Store** behaviour and no category list of our own: AltStore's eight values are the format.
- No guessing a category from an app's name or description.
- `appPermissions` is not part of this spec. The survey's rules for it are in [docs/store-compatibility.md](../../docs/store-compatibility.md): every privacy key needs a non-empty usage description (an empty one fails the whole source in AltStore and SideStore), and the object form `{ "entitlements": [...], "privacy": { "NS…UsageDescription": "…" } }` is the only one every Store reads the same way. In AltStore, listing privacy keys without the entitlements does not stop the "undeclared permissions" alert. That needs entitlements from the code signature, which partial downloads do not read today.

## Rules this must keep

- Never change a published identity. `category` is not one: it may change when the mapping or a genre changes.
- Validate before writing: `validateApp` rejects a `category` that is not one of the eight strings, as a last guard.
- The IPA's facts win over the JSON.
- No new npm dependency.

## Steps

| # | Step | Blocked by | Status |
| --- | --- | --- | --- |
| 01 | [Category from the IPA's genre or the Entry](issues/01-category-in-source-files.md) | the IPA re-read that stores `genreId` and `genre` | needs-triage |
| 02 | [Categories on the website](issues/02-categories-on-the-site.md) | 01 | needs-triage |

## Comments

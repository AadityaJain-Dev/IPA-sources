# Source categories: one App Store category per app, in every Store and on the site

Status: ready-for-agent

Step 02 (the website) is on hold (roadmap decision 23). Step 01 waits for [app-store-lookup 01](../app-store-lookup/issues/01-lookup-step.md): the re-read found an `iTunesMetadata.plist` in only 1 of 16,569 IPAs, so genres come from Apple's lookup API instead (decided 2026-12-28).

Written 2026-12-27. Part of the [roadmap](../roadmap.md). Vocabulary: [GLOSSARY.md](../../GLOSSARY.md). How each Store reads `category`: [docs/store-compatibility.md](../../docs/store-compatibility.md), "`category` and `appPermissions` across Stores".

## Goal

Every app in a **Source File** carries a `category` that each **Store** puts on the right shelf. The site shows each app's full App Store genre ("Photo & Video", "Games › Puzzle") from our own records, with the same eight Store categories as coarse filters. Both come from the App Store genre inside the IPA, so they are facts about the app, not guesses.

## What is true today

- `src/source-file.js` (~232) copies an **Entry**'s own `category` unchanged (`text(entry.category)`): any string passes through. In the **Aggregate Repo** only FastSign's own app has one ([docs/aggregate-repo.md](../../docs/aggregate-repo.md)), and no published app has a `category` today.
- `docs/design.md` *Source File format* disagrees with itself: one bullet (~238) says `category` is copied unchanged, the next (~239) says it is always one of the eight. Step 01 rewrites both into one bullet.
- `buildSourceFile` sees only one **Source**'s apps (`src/source-file.js` ~342–347), so it cannot look at other **Sources** on its own.
- The facts store has no genre. A planned one-time IPA re-read will read `iTunesMetadata.plist` (official name, developer, genre) and each app's `NS*UsageDescription` keys. This spec needs the genre from that re-read, specced in [ipa-reread](../ipa-reread/spec.md).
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

1. **The App Store genre**: the `genreId` from `iTunesMetadata.plist` of the newest build of the **Variant** that has one, mapped by the table below. When no build of this **Variant** has one, take the newest build of any **Variant** of the same **App**, across all **Sources**, by real bundle ID: a tweak does not change what an app is. When no build has one (nearly always), take the `primaryGenreId` of the real bundle ID's record in the **Backend**'s `app-store.jsonl` ([app-store-lookup](../app-store-lookup/spec.md)). The pipeline builds a map of real bundle ID → newest genre from the facts store once per run, and passes it to `buildSourceFile` through its context (roadmap decision 22). The genre is a fact from the IPA, and the IPA's facts win.
2. **The Entry's own `category`**, when it maps onto the eight values by the alias rule below.
3. **Nothing**: write no `category`. AltStore, SideStore and BariStore then show the app under Other, the same as an explicit `other`, and Feather and Ksign show no Category row instead of "Other". `other` is written only when a genre maps to it.

`category` is always a lowercase string from the eight values, or absent (decided 2026-12-27, recorded in [docs/design.md](../../docs/design.md) *Source File format*). It is never a free-form genre: AltStore, SideStore and BariStore would file the app under Other. A value that maps to none of the eight is never passed through, so the same app is never on a shelf in one Store and shown raw in another. The full genre goes on the site only.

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

The table lives in one place in the code, with a test per row. It is accepted as written (roadmap decision 22).

### An Entry's own `category`

- Trim and lowercase it. Then it must equal one of the eight values, or one of these aliases: `game` → `games`; `photo & video`, `photo and video`, `photo` and `video` → `photo-video`; `utility` and `tools` → `utilities`; `social networking` → `social`; `developer tools` → `developer`. Anything else, such as "Tweaked" or "Emulators", is dropped and counted in the run report as an unknown category.
- It is used only when no build of the **App** has a genre.

### The facts store

- The re-read adds these fields from `iTunesMetadata.plist` to each IPA's record, inside its `appStore` object ([ipa-reread](../ipa-reread/spec.md) steps 09 and 11): `genreId` (a number), `genre` (a string, the English name), and `subgenres` (a list of `{ genreId, genre }`, in the plist's order). All are `null` when the file is missing or has no genre. This spec only reads them. Reading the plist is the re-read's job.
- A version 1 record (read before the re-read), `appStore: null` and `genreId: null` all mean "no genre" (roadmap decision 18). Then the next step of *The category of an app* applies.
- The facts store keeps Apple's original `genre` and `subgenres`. Only the **Source Files** get one of the eight categories (roadmap decision 22).

### The website

On hold (roadmap decision 23): step 02 will target whatever page the website redesign produces. What follows is the agreed intent, not a page design.

The site is built from our own records (the facts store and the **Variants**), not from the **Source Files**, so it is not limited to the eight Store values. It keeps Apple's original genre and subgenres (roadmap decision 22).

- **The full genre** is shown for each app: the App Store `genre`, then its first subgenre after ` › ` when there is one ("Photo & Video", "Games › Puzzle"). It comes from the same build the Store category comes from (step 1 of *The category of an app*). An app with no genre in any build shows no genre, never the **Entry**'s own `category`: that is the **Source**'s text, not a fact from the IPA.
- **The eight Store categories are coarse filters**: `index.html` gets a category filter next to the type filter, using AltStore's names ("Photo & Video", "Developer"…). It shows the **Sources** that have at least one app in any chosen category, and it is kept in the URL hash like the other filters. Apps without a category count as Other, as in the Stores.
- `index.json` gets, per **Source**:
  - `categories`: the number of published apps in each of the eight categories, with apps without a category counted under `other`
  - `genres`: the number of published apps per full genre (`"Games › Puzzle": 3`), leaving out apps with no genre
- Each **Source**'s row shows its two largest full genres.
- The eight values and their names come from the same table in the code as the **Source Files**' `category`, so the filters and the Stores never disagree.

## Non-goals

- No new **Store** behaviour and no category list of our own: AltStore's eight values are the format.
- No guessing a category from an app's name or description.
- No `appPermissions` in **Source Files**: decided on 2026-12-27 ([closed](../closed.md), [docs/design.md](../../docs/design.md) *Non-goals*). Without entitlements, which need the whole compressed main program, AltStore's alert stays anyway. An empty usage description would make AltStore and SideStore reject the whole **Source File**. The permission keys the re-read collects stay internal data for the website, which is outside this spec.

## Rules this must keep

- Never change a published identity. `category` is not one: it may change when the mapping or a genre changes.
- Validate before writing: `validateApp` rejects a `category` that is not one of the eight strings, as a last guard.
- The IPA's facts win over the JSON.
- No new npm dependency.

## Steps

| # | Step | Blocked by | Status |
| --- | --- | --- | --- |
| 01 | [Category from the App Store genre or the Entry](issues/01-category-in-source-files.md) | app-store-lookup/01 | ready-for-agent |
| 02 | [Genres and categories on the website](issues/02-categories-on-the-site.md) | 01, the website redesign (on hold) | needs-triage |

## Comments

> *This was generated by AI during triage.*

- Status → `ready-for-agent` for the spec and step 01. Step 02 → `needs-triage`, on hold with the website (roadmap decision 23).
- The genre table is accepted as written; the "maintainer should confirm" line is gone (decision 22).
- "Any **Variant** of the same **App**" means across all **Sources**, by real bundle ID. `buildSourceFile` sees one **Source** only, so the pipeline builds a real bundle ID → newest genre map and passes it in. Step 01 therefore also touches `src/pipeline.js` (decision 22).
- A version 1 record, `appStore: null` and `genreId: null` all mean "no genre" (decision 18). This replaces "not known yet".
- The facts store and the website keep Apple's original genre and subgenres; only **Source Files** get the eight categories (decision 22).
- `docs/design.md` ~238 and ~239 disagree; step 01 rewrites them into one bullet.

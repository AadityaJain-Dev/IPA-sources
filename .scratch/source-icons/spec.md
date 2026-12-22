# Source icons: show each Source's own picture, and notice when it changes

Status: ready-for-agent

Drafted 2026-12-22 from a check of every saved icon against the live pictures. Vocabulary: [GLOSSARY.md](../../GLOSSARY.md) (see **Source Icon**). The current behaviour is *Source icons* in [docs/design.md](../../docs/design.md).

## Goal

A visitor recognises a **Source** by its picture. If our **Source Icon** differs from the one the **Source** shows itself, they may think it is a different **Source**, or a fake. So every **Source Icon** must be the **Source**'s own current picture, and a change upstream must be noticed.

## What the check found (2026-12-22)

All 41 **Sources** were compared with their live pictures, byte for byte where possible.

- **AltStore is wrong.** `icons/altstore.png` is Backblaze's red flame logo (byte-identical to Backblaze's touch icon). The cause: `sources.json` gives AltStore's `website` as `https://cdn.altstore.io`, which redirects to backblaze.com. The published **Source File** carries that `website` too, so its link also lands on Backblaze.
- **WuXu's Library differs.** The saved icon is the owner's GitHub avatar (a straw-hat samurai); WuXu's own catalog uses a different picture (an armoured samurai with a horned helmet).
- **Every Telegram icon (13) matches** the channel's current photo exactly.
- **Every other saved icon is the Source's own picture**: either its catalog icon, its website icon, or (where the catalog has none) the owner's GitHub avatar.
- **Six tiles could be real pictures**: ryuksign, dvntm, pokemmo, madari-media, melonx, scholars-lounge (catalog, logo or Telegram photo found). bunduuk has only an SVG favicon its catalog does not use; ramramzz has nothing.
- **Two `telegram` match values are not channel names.** `scholars-lounge` is fastsign's internal label for `@thescholarslounge`; `ipa-dark` is not a channel (the real one is `@ipa_dark`). They are what the **Download Origin** rules match on, so they stay.
- **Nothing records where an icon came from**, so a **Source** that changes its picture silently drifts out of date.

## Non-goals

- No change to **Developer Source** avatars (built and refreshed by the build already). A **Developer** whose GitHub avatar is the default pattern still gets it.
- No automatic replacing of saved icons. A changed picture is a human decision: it might be a rebrand, or a channel taken over.
- No running the icon check on GitHub Actions. Like the seed, it runs locally.
- No hotlinking: icons stay copies served from `<baseURL>/icons/`.
- No change to app icons inside **Source Files**.
- No change to any published identity (`slug`, `identifierPrefix`, **Variant IDs**) or to any `match` rule.

## Design

### 1. The rule: which picture is a Source's icon

Take the first that exists:

1. **The icon the Source sets in its own catalog file**: its top-level `iconURL`, else `META.repoIcon`. This is what a **Store** shows when someone adds that catalog directly, so it is the strongest "same Source" signal. It counts even when it is the icon of the **Source**'s main app (dvntm, ryuksign).
2. **The picture where people meet it**: the Telegram channel's photo, or the project's own logo or app icon (largest size offered; a website's touch icon when nothing better exists).
3. **The GitHub owner's avatar**, unless it is GitHub's default generated pattern.
4. **A generated tile** (as today).

The saved file must be PNG or JPEG (the build accepts nothing else). A picture only offered as SVG or ICO counts as not existing.

### 2. Record where each icon came from: `iconFrom`

Each **Source** in `sources.json` with a saved icon gets `iconFrom`, one of:

| Form | Means | The picture is |
| --- | --- | --- |
| `{ "catalog": "<url>" }` | rule 1 | the catalog JSON's `iconURL`, else `META.repoIcon` |
| `{ "telegram": "<handle>" }` | rule 2 | the `og:image` of `https://t.me/<handle>` (the image links themselves expire) |
| `{ "image": "<url>" }` | rule 2 | that file |
| `{ "github": "<owner>" }` | rule 3 | `https://github.com/<owner>.png?size=256` |

- `iconFrom` is information for people and the check below. The build does not download anything because of it.
- Loading `sources.json` rejects an `iconFrom` that is not exactly one of these forms with a valid `https` URL or a non-empty name, like other config errors.
- A test checks the data: every file in `icons/` belongs to a **Source** in `sources.json`, every saved icon has an `iconFrom`, and every `iconFrom` has a saved icon. A **Source** with neither gets a tile, which is allowed.

### 3. `npm run icons:check`

A local, report-only command (`scripts/check-icons.js`).

- For each **Source** with `iconFrom`, find the picture's current URL (reading the catalog or the t.me page first when needed), download it, and compare its SHA-256 with the saved file.
- Report one line per **Source**: `same`, `changed`, `unreachable` (with the reason), or `no iconFrom` (a saved icon without one). End with counts.
- A `changed` picture is saved to `.cache/icons-check/<slug>.<ext>` for the maintainer to look at. Nothing in `icons/` is touched. The maintainer copies it over by hand if it is right.
- Exit with code 1 when anything is `changed` or `no iconFrom`, 0 otherwise. `unreachable` alone is not a failure: hosts go down.
- Polite and safe, like the avatar download: one request at a time, `ipaReads.delayMs` apart, the bot User-Agent, a 15 s timeout, at most 5 MB a file, redirects followed only over HTTPS. Downloads are untrusted data: hashed and saved, never decoded or run.
- Tested with a fake `fetch`, as `avatars.test.js` does.

### 4. Data fixes

`website` changes (none is a published identity):

- `altstore`: `https://cdn.altstore.io` → `https://altstore.io`.
- `scholars-lounge`: add `https://t.me/thescholarslounge`.
- `iosdecrypted`: add `https://t.me/iosdecrypted` (the channel our icon comes from; fastsign links its forum group, which uses the same logo on another background).

Icons and their `iconFrom` (download each file again when implementing, and view it before saving):

| slug | Change | `iconFrom` |
| --- | --- | --- |
| altstore | **replace** with AltStore's current icon (teal star) | `image`: `https://altstore.io/images/webclip.png` |
| wuxu-s-library | **replace** with the catalog's picture | `image`: `https://i.imgur.com/g17kMl9.jpeg` (the catalog wraps it in a duckduckgo proxy URL, twice in one file, so point at the image itself) |
| hot-tub | **replace** with the app icon (same bathtub, the app's own style, 1024 px) | `image`: `https://cdn.hottubapp.io/assets/appicon.png` |
| fouad-raheb | **replace** with the 512 px copy of the same picture | `image`: `https://fouadraheb.com/icons/icon-512x512.png` |
| apptesters-ipa-repo | **replace** with the catalog copy (same design) | `catalog`: `https://raw.githubusercontent.com/apptesters-org/AppTesters_Repo/main/apps.json` |
| owo-source | **replace** with the catalog copy (same design) | `catalog`: `https://raw.githubusercontent.com/OwO-Network/Repo/main/apps.json` |
| quantum-source | **replace** with the catalog copy (same design, circled) | `catalog`: `https://raw.githubusercontent.com/QuarkSources/quarksources.github.io/main/quantumsource.json` |
| nexsideloading | **replace** with the catalog copy (same "N") | `catalog`: `https://raw.githubusercontent.com/NexSideloading/app-source/main/repo.json` |
| dvntm | **add** (now a tile): the catalog icon (YTLite's) | `catalog`: `https://raw.githubusercontent.com/dvntm0/AltStore/main/repo.json` |
| ryuksign | **add**: the catalog icon (RyukGram's "RG") | `catalog`: the catalog at `source.ryuksign.com` (confirm its exact URL; the icon is `https://source.ryuksign.com/assets/ryukgram-icon.png`) |
| pokemmo | **add**: the app logo, 1024 px (the catalog sets no Source icon) | `image`: `https://pokemmo.com/build/images/altstore.f5930b35.png` (a hashed name: expect `unreachable` after their next deploy) |
| madari-media | **add**: the logo on its download host | `image`: `https://downloads.madari.media/icon_new.jpg` |
| melonx | **add**: the project logo | `image`: `https://melonx.org/logo.png` |
| scholars-lounge | **add**: the group's photo | `telegram`: `thescholarslounge` |
| crystall1ne | keep | `catalog`: the catalog at `alt.crystall1ne.dev` (confirm its exact URL; the icon is `.../resources/media/the_icon.png`) |
| cypwn-ipa-library | keep | `catalog`: `https://ipa.cypwn.xyz/cypwn.json` |
| tubevault | keep | `catalog`: `https://repo.ballermc.com/repo.json` |
| sidestore-connect | keep | `image`: `https://connect.sidestore.io/apple-touch-icon.png` |
| libretro | keep (96 px is the largest offered) | `image`: `https://www.libretro.com/wp-content/uploads/2016/01/ic_launcher.png` |
| scummvm | keep | `image`: `https://www.scummvm.org/apple-touch-icon.png` |
| unc0ver | keep | `image`: `https://unc0ver.dev/Icon.png` |
| neoncat-og-trollstore-ipas | keep (its main catalog sets no icon; the other one's is a stray Minions picture) | `github`: `Neoncat-OG` |
| swaggyp36000-trollstore-ipas | keep (no catalog icon) | `github`: `swaggyP36000` |
| randomblock1-altstore, randomblock1 | keep (no catalog icon) | `github`: `Randomblock1` |
| the 13 Telegram channels | keep | `telegram`: iosdecrypted, Sa1y0miii, kamohacks, ipavault, ipa_dark, riftysIPAlibrary, tdmbest_ipas, blatants, glesign, ciesIPAs, spyg_vault, binnichtaktivsipas, compiledipas |
| bunduuk, ramramzz | keep the tile (no PNG/JPEG picture of their own) | none |

Run `npm run icons:check` at the end: every line should be `same`.

### 5. Docs

- [docs/design.md](../../docs/design.md), *Source icons*: replace "a saved copy of the Source's public picture (…)" with the rule in part 1, describe `iconFrom` and `icons:check`, and add `iconFrom` to the `sources.json` field list.
- [README.md](../../README.md): add `npm run icons:check` to the commands, and say in the `icons/` row that each file's origin is in `sources.json`.
- [AGENTS.md](../../AGENTS.md): add `npm run icons:check` to *Commands*.
- When built: delete this folder and add a line to [.scratch/closed.md](../closed.md).

## Found along the way, not in scope

- `randomblock1` and `randomblock1-altstore` now point at one repository (`Randomblock1/randomsource` redirects to `Randomblock1/altstore`). Two **Sources**, one upstream: worth its own look.
- The `compiledipas` channel is now titled "Random IPAs"; `docs/other-sources.md` still calls it "Jayden's IPAs".
- Saved icons have no size limit. TubeVault's is 0.9 MB at 1254 px, heavy for a list. Shrinking needs an image library, which this repo avoids.

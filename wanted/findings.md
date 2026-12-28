# Wanted: what we found about each entry

Notes on the entries in the three Wanted Lists next to this file. The lists hold names only and this repository never fetches them; this file says why each entry is there and what was seen when it was looked at. Nothing here is read by code, and a test checks only that the lists stay well-formed.

Sources of the facts: [docs/other-sources.md](../docs/other-sources.md) (checked 2026-12-22 against `https://fastsign.dev/repo.json`) and the [website-bridge spec](../.scratch/website-bridge/spec.md) (front pages and `robots.txt` fetched once on 2026-12-22). Websites are written with `(dot)`, as in `websites.json`, so nothing here is a working link.

Being on a list is not an approval. An entry sits here because it has no feed this repository can read. The out-of-scope websites are listed so that nobody has to find them again, and so a **Bridge** builder can see why each one is hard.

## GitHub (`github.json`, 17)

Each repository publishes `.ipa` files. Newest IPA as seen on 2026-12-22. None of these is in Alan's repo, except where noted.

| Entry | App | Finding |
| --- | --- | --- |
| `G-Ray/pikatorrent` | PikaTorrent | Torrent client, open source. Newest IPA v0.15.0, 2026-01-11 |
| `JellyBookOrg/JellyBook` | JellyBook | Ebook reader. v1.4.2, 2026-10-26. Wants Release builds only |
| `Lrdsnow/PureKFD` | PureKFD | iOS customisation. 6.0.2, 2024-11-23: old, may be abandoned |
| `NguyenASang/SNMessenger` | SNMessenger | Facebook Messenger tweak. v2.0.0, 2025-07-29 |
| `OpenMinis/OpenMinis` | Minis | AI chatbot. `ios-v1.17-beta-build16`, 2026-12-13: beta tags |
| `RyanYuuki/AnymeX` | AnymeX | Anime streaming. v3.2.3, 2026-12-20 |
| `Spyou/Zangetsu` | Zangetsu | Streaming with Stremio add-ons. v2.3.8.1, 2026-12-11. Ships iOS and Apple TV builds |
| `TheVolecitor/BeatBoss` | BeatBoss | Plugin-based music streaming. 2.0.8, 2026-12-21 |
| `Uriel-App/Uriel` | Uriel | Streaming. v1.1.2, 2026-04-27. Its website links to this GitHub release |
| `akashdh11/skystream` | SkyStream | Streaming. v2.9.0, 2026-10-17 |
| `appketsu/KETSU-IPA` | Ketsu | Anime streaming. `KETSU.ipa` is committed to the repository and replaced in place, so there is no release history |
| `c12n/ferry` | Ferry | Mobile hotspot tool. v1.4.0, 2026-12-20 |
| `mongoosemonke504/NebuloIPTV` | NebuloIPTV | Live sports. V3.3.0, 2026-12-18 |
| `snozxyx/tatakai` | Tatakai | Extension-based anime. v6.4.7, 2026-12-07 |
| `swipt-automation/Swipterm` | Swipterm | Terminal and Linux environment. Only a `nightly` release, 2026-12-21; also on TestFlight |
| `tfourj/Palladium` | Palladium | Video downloader. v1.5.2, 2026-12-08 |
| `viktor-svirsky/tether` | Tether | Mobile hotspot tool. v1.16.1, 2026-12-19 |

Five more apps have a GitHub repository but no IPA in their releases (nxnative, iSponsorBlock, SponsorBlock for YT Music, SCInsta, OpenYouTubeSafariExtension), so they are not listed. The tweaks among them ship `.deb` or `.dylib` files to inject into another app.

## Telegram (`telegram.json`, 16)

This repository never runs a Telegram client, so these channels need a **Bridge** ([telegram-bridge spec](../.scratch/telegram-bridge/spec.md)). 14 of them reach us today only through the Aggregate Repo's proxy: they are the Sources of kind `telegram` in [sources.json](../sources.json). The two below are the ones it does not carry.

| Entry | Finding |
| --- | --- |
| `iOSAppsFree` | Tweaked apps. Not in Alan's repo |
| `melonipas` | "MelonsIPAs", tweaked apps. Not in Alan's repo |

## Websites (`websites.json`, 23)

Almost none of these publishes a feed, so each would need a **Bridge** ([website-bridge spec](../.scratch/website-bridge/spec.md)). "Robots" means the site's `robots.txt` as fetched on 2026-12-22.

### Direct `.ipa` links in the page (build first)

| Entry | Finding |
| --- | --- |
| `vysetv(dot)cc` | VyseTV, open source (code on GitLab). The page links `VyseTV-unsigned.ipa` and `VyseTV-AppleTV-unsigned.ipa` |
| `flystream(dot)net/apps` | Fly Stream, closed source. The page links `/ios.ipa` and `/appletv.ipa` |

### A public API

| Entry | Finding |
| --- | --- |
| `archive(dot)org/details/iOSObscura` | iOSObscura. archive.org's documented metadata API (`/metadata/<item>`) lists every file. Old App Store apps, many decrypted with Clutch |

### Needs a short investigation first

| Entry | Finding |
| --- | --- |
| `stuffed18(dot)github(dot)io/ipa-archive-updated` | IPA Archive, an app archive and search engine. The page is a 4 KB shell; the data loads from somewhere else |
| `anyipa(dot)me` | AnyIPA, decrypted App Store apps. React app behind Cloudflare |
| `armconverter(dot)com/store` | ARM Store, decrypted App Store apps. JavaScript app |
| `iosvizor(dot)com` | iOSVizor, tweaked apps with a request form. Server-rendered; downloads are on each app's own page |
| `help(dot)shiopa(dot)com/docs` | Shiopa Mobile (streaming) and Shimu (music). Documentation pages; the download links lead elsewhere |
| `eclipsemusic(dot)app` | Eclipse, module-based music streaming. No IPA link; may install through a Store link |
| `stremioorigin(dot)com` | Stremio Origin. No IPA link; a GitHub organisation (`stremio-origin`) exists, worth checking for releases |
| `vyla(dot)cc/products/go` | Vyla iGo, open source (code on GitLab). Install instructions only |
| `pairvpn(dot)com/hotspot` | PairVPN Hotspot. No IPA link |

### Reach us already, indirectly

| Entry | Finding |
| --- | --- |
| `appdb(dot)to` | AppDB, an app library. 568 Entries in Alan's repo credit it, repackaged by Neoncat and swaggyP36000 |
| `ipalibrary(dot)me` | IPALibrary, tweaked apps. 108 Entries in Alan's repo credit it, repackaged the same way |
| `blatants(dot)fyi` | Blatant's IPA Library, tweaked apps. Its Telegram channel is already in Alan's repo (34 Entries); the website itself has no feed |

### Out of scope for a Bridge, with the reason

These are listed so the reason is not lost. An entry here is a record, not a plan.

| Entry | Finding |
| --- | --- |
| `www(dot)raincord(dot)dev` | raincord, modded Discord clients (tweak). Robots disallows everything |
| `adrama(dot)app` | aDrama, Asian drama streaming. Robots disallows everything |
| `firesidereader(dot)com` | Fireside, ebook reader. Robots disallows everything |
| `iosboom(dot)com` | iosBoom, tweaked app library. Robots disallows everything |
| `legacystore(dot)app` | Legacy Store, classic app archives. Robots disallows everything |
| `4pda(dot)to/forum` | 4PDA, tweaked apps (Russian-language forum). Answers 403, and the files need a forum login |
| `platinmods(dot)com` | PlatinMods, tweaked apps. Needs an account |
| `strexoplayer(dot)onrender(dot)com` | StrexoPlayer, video player with Stremio sync. TestFlight only, and TestFlight never hands out an IPA |

## Not on a list

- **ShrubLibrary** (`shrublibrary(dot)pages(dot)dev`) is an aggregator of other feeds, like fastsign. How much it overlaps Alan's repo is unknown.
- **The feed gaps** (AppTesters, Neoncat-OG, CyPwn, driftywinds) are builds missing from Sources we already publish, so a feed collector closes them, not a Wanted List.

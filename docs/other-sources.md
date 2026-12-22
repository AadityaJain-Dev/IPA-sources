# Other IPA sources

A sorted copy of the iOS sections of the FMHY "Mobile" page (iOS Tools, Jailbreaking, Sideloading, Adblocking, Privacy, iPAs, Telegram Channels, Social Media Apps, Audio, Podcasts / Radio, Relaxation, Streaming, Anime, YouTube Apps, Reading), saved in December 2026. It is a starting point for adding **Sources** beyond the **Aggregate Repo**.

How each link was checked, on 2026-12-22:

- **Developer websites** (GitHub repos included) were downloaded once and searched for App Store links, which were looked up with Apple's public iTunes Lookup API. Where the site had none, the app name was searched on the US App Store and a hit was kept only when its name and developer matched; each of those was checked by hand.
- **In Alan's repo** was checked against `https://fastsign.dev/repo.json` on 2026-12-22: by the app's own GitHub releases where it has them, otherwise by Entry name, with every name match checked by hand.
- Only iOS apps and the places that supply their IPAs are kept. Left out: sideloading, signing and jailbreak tools, decrypter bots, links that are not iOS apps (desktop tools, browser extensions, Shortcuts, websites), apps that are free on the App Store (178: 93 linked straight to the App Store, 85 from developer websites), App Store and TestFlight search sites, communities, guides, and links to other FMHY pages.

| Group | Count |
| --- | ---: |
| [Apps: paid on the App Store](#1a-paid-on-the-app-store) | 1 |
| [Apps: not on the App Store](#1b-not-on-the-app-store) | 77 |
| [IPA sources: AltStore-format feeds](#2a-altstore-format-feeds) | 6 |
| [IPA sources: libraries](#2b-ipa-libraries) | 17 |
| [IPA sources: Telegram channels](#2c-telegram-channels) | 15 |

## 1. Apps

Links to the app's own website or code repository.

### 1a. Paid on the App Store

| App | What it is | App Store | Price | Note |
| --- | --- | --- | --- | --- |
| [UTM](https://getutm.app/) | Virtual Machines | [UTM Virtual Machines](https://apps.apple.com/app/id1538878817) | $9.99 | UTM SE (no JIT) is free: id1564628856. The full app is free to sideload from GitHub. |

### 1b. Not on the App Store

No App Store link on the developer's site, and no matching app in the US App Store. These are the apps an IPA **Source** adds something for.

Kind: **Tweak** is a modified copy of someone else's app; **TestFlight** is a public beta; **Open source** has a public code repository; **Other** is a closed-source app shipped as an IPA.

| App | Section | What it is | Kind | Code | In Alan's repo |
| --- | --- | --- | --- | --- | --- |
| [PairVPN Hotspot](https://pairvpn.com/hotspot) | iOS Tools | Create Mobile Hotspots | Other |  | No |
| [Tether](https://github.com/viktor-svirsky/tether) | iOS Tools | Create Mobile Hotspots | Open source | [code](https://github.com/viktor-svirsky/tether) | No |
| [Ferry](https://github.com/c12n/ferry) | iOS Tools | Create Mobile Hotspots | Open source | [code](https://github.com/c12n/ferry) | No |
| [iTorrent](https://github.com/XITRIX/iTorrent) | iOS Tools | Torrent Clients. Publishes its own AltStore feed. | Open source | [code](https://github.com/XITRIX/iTorrent) | Yes |
| [PikaTorrent](https://www.pikatorrent.com/) | iOS Tools | Torrent Clients | Open source | [code](https://github.com/G-Ray/pikatorrent) | No |
| [Minis](https://openminis.app/) | iOS Tools | AI Chatbots | Open source | [code](https://github.com/OpenMinis/OpenMinis) | No |
| [Santander](https://github.com/NSAntoine/Santander) | iOS Tools | File Managers | Open source | [code](https://github.com/NSAntoine/Santander) | Yes |
| [WQFiles](https://github.com/kolbicz/WQFiles) | iOS Tools | Data Manager + Cache Cleaner / iOS 15=27 | Open source | [code](https://github.com/kolbicz/WQFiles) | Yes |
| [Swipterm](https://github.com/swipt-automation/Swipterm) | iOS Tools | Linux Environment & Ghostty-Based Terminal | TestFlight | [code](https://github.com/swipt-automation/Swipterm) | No |
| [Husk](https://itslevii.dev/Husk/) | iOS Tools | Run Android Apps on iOS | Open source | [code](https://github.com/Leviidev/Husk) | Yes |
| [Andarium](https://andarium.net/) | iOS Tools | Run Android & Linux Apps on iOS | Open source | [code](https://github.com/imxieyi/Kernarium) | Yes |
| [Madeira](https://github.com/willfaust/Madeira) | iOS Tools | Run x86-64 PC Games on iOS | Open source | [code](https://github.com/willfaust/Madeira) | Yes |
| [Applesauce](https://github.com/johnny901901901/touchHLE) | iOS Tools | Run Legacy 32-bit iOS Games on Modern iDevices | Open source | [code](https://github.com/johnny901901901/touchHLE) | Yes |
| [nxnative](https://github.com/seedds/nxnative) | iOS Tools | Run Switch Games on iOS | Open source | [code](https://github.com/seedds/nxnative) | No |
| [MuffinStore](https://github.com/mineek/MuffinStore) | iOS Tools | iOS App Downgraders | Open source | [code](https://github.com/mineek/MuffinStore) | Yes |
| [GetMoreRam](https://github.com/hugeBlack/GetMoreRam) | iOS Tools | Enables Increased Memory Limit for Sideloaded Apps | Open source | [code](https://github.com/hugeBlack/GetMoreRam) | Yes |
| [PureKFD](https://github.com/Lrdsnow/PureKFD) | iOS Tools | iOS Customization Apps | Open source | [code](https://github.com/Lrdsnow/PureKFD) | No |
| [Misaka](https://github.com/straight-tamago/misaka) | iOS Tools | iOS Customization Apps | Open source | [code](https://github.com/straight-tamago/misaka) | Yes |
| [Palladium](https://getpalladium.app/) | iOS Tools | Video Downloaders | Open source | [code](https://github.com/tfourj/Palladium) | No |
| [TrollRecorder](https://github.com/owngoal-dev/TrollRecorder) | iOS Tools | Call Recorder / Check Local Call Recording Laws | Open source | [code](https://github.com/owngoal-dev/TrollRecorder) | Yes |
| [iSponsorBlock](https://github.com/Galactic-Dev/iSponsorBlock) | iOS Adblocking | Skip YouTube Sponsorships | Tweak | [code](https://github.com/Galactic-Dev/iSponsorBlock) | No |
| [SponsorBlock for YT Music](https://github.com/dayanch96/SponsorBlock-YouTubeMusic) | iOS Adblocking | Skip Non-Music Segments in YouTube Music | Tweak | [code](https://github.com/dayanch96/SponsorBlock-YouTubeMusic) | No |
| [raincord](https://www.raincord.dev/) | Social Media Apps | Modded Discord Clients | Tweak |  | No |
| [Unbound](https://unbound.rip/) | Social Media Apps | Modded Discord Clients | Tweak | [code](https://github.com/marioparaschiv/unbound) | Yes |
| [RedditFilter](https://github.com/level3tjg/RedditFilter) | Social Media Apps | Reddit Clients / Make Sure to Follow the | Tweak | [code](https://github.com/level3tjg/RedditFilter) | Yes |
| [Apollo Reborn](https://apolloreborn.app/) | Social Media Apps | Reddit Clients / Make Sure to Follow the | Tweak | [code](https://github.com/Apollo-Reborn/Apollo-Reborn) | Yes |
| [BHTwitter](https://github.com/BandarHL/BHTwitter) | Social Media Apps | Twitter / X.com Apps | Tweak | [code](https://github.com/BandarHL/BHTwitter) | Yes |
| [NeoFreeBird](https://github.com/NeoFreeBird/app) | Social Media Apps | Twitter / X.com Apps | Tweak | [code](https://github.com/NeoFreeBird/app) | Yes |
| [RyukGram](https://t.me/ryukgram) | Social Media Apps | Instagram Tweaks | Tweak | [code](https://github.com/faroukbmiled/RyukGram) | Yes |
| [Sparkle](https://github.com/efibalogh/sparkle-ig/) | Social Media Apps | Instagram Tweaks | Tweak | [code](https://github.com/efibalogh/sparkle-ig/) | Yes |
| [SCInsta](https://github.com/SoCuul/SCInsta) | Social Media Apps | Instagram Tweaks | Tweak | [code](https://github.com/SoCuul/SCInsta) | No |
| [SNMessenger](https://github.com/NguyenASang/SNMessenger) | Social Media Apps | Facebook Messenger Tweak | Tweak | [code](https://github.com/NguyenASang/SNMessenger) | No |
| [TwitchUnblock](https://github.com/MXFia19/TwitchUnblock) | Social Media Apps | Twitch Clients | Tweak | [code](https://github.com/MXFia19/TwitchUnblock) | Yes |
| [KickUnblock](https://github.com/ismaeltechwastaken/KickUnblock) | Social Media Apps | Kick Client | Tweak | [code](https://github.com/ismaeltechwastaken/KickUnblock) | Yes |
| [Chance](https://github.com/moffatman/chan) | Social Media Apps | 4chan App | TestFlight | [code](https://github.com/moffatman/chan) | Yes |
| [Watusi](https://watusi.fouadraheb.com/) | Social Media Apps | WhatsApp Patchers | Tweak | [code](https://github.com/FouadRaheb/Watusi-for-WhatsApp) | Yes |
| [EeveeSpotifyReincarnated](https://t.me/eeveespotify_hazel) | iOS Audio | Spotify / Ad-Free / Sideloaded | Tweak | [code](https://github.com/estrogencat/EeveeIPA) | Yes |
| [MaxMusic](https://github.com/Mark02-2012/MaxMusic) | iOS Audio | Modded YouTube Music / Ad-Free | Tweak | [code](https://github.com/Mark02-2012/MaxMusic) | Yes |
| [Mornye](https://mornye.com/) | iOS Audio | Multi-Site Audio Downloader / Playlist Extractor | Open source | [code](https://github.com/mornyeapp/Mornye-Extension) | Yes |
| [SpotC++](https://spotc.yodaluca.dev/) | iOS Audio | Spotify / Ad-Free / Sideloaded | Tweak | [code](https://github.com/SpotCompiled/SpotC-Plus-Plus) | Yes |
| [Shrubify](https://shrubify.pages.dev/) | iOS Audio | Spotify / Ad-Free / Sideloaded | Tweak | [code](https://github.com/ShrubHub-iOS/Shrubify) | Yes |
| [Vitrine](https://github.com/My-Name-Is-Jeff/vitrine) | iOS Audio | Spotify / Ad-Free / Sideloaded | Tweak | [code](https://github.com/My-Name-Is-Jeff/vitrine) | Yes |
| [Taurus](https://github.com/samj-exe/taurus) | iOS Audio | Spotify / Ad-Free / Sideloaded | Tweak | [code](https://github.com/samj-exe/taurus) | Yes |
| [Eclipse](https://eclipsemusic.app/) | iOS Audio | Module-Based Streaming | Other |  | No |
| [BeatBoss](https://beatboss.thevolecitor.qzz.io/) | iOS Audio | Plugin-Based Streaming | Open source | [code](https://github.com/TheVolecitor/BeatBoss) | No |
| [Shimu](https://help.shiopa.com/docs/shimu#get-shimu) | iOS Audio | Streaming | Other |  | No |
| [ByeTunes](https://github.com/EduAlexxis/ByeTunes) | iOS Audio | Bypass iTunes + Directly Add Music / Ringtones | Open source | [code](https://github.com/EduAlexxis/ByeTunes) | Yes |
| [Nuvio](https://github.com/NuvioMedia/NuvioMobile) | iOS Streaming | Movies / TV / Anime | Open source | [code](https://github.com/NuvioMedia/NuvioMobile) | Yes |
| [Nuvio Enhanced](https://github.com/luqmanfadlli/NuvioMobile-Enhanced) | iOS Streaming | Movies / TV / Anime | Open source | [code](https://github.com/luqmanfadlli/NuvioMobile-Enhanced) | Yes |
| [Stremio](https://www.stremio.com/) | iOS Streaming | Movies / TV / Anime. An App Store app named "Stremio: Movies & Series" (id6844325149) is from an unrelated developer. | Other |  | Yes |
| [Stremio Origin](https://stremioorigin.com/) | iOS Streaming | Movies / TV / Anime | Open source | [code](https://github.com/stremio-origin) | No |
| [Shiopa Mobile](https://help.shiopa.com/docs/) | iOS Streaming | Movies / TV / Anime | Other |  | No |
| [VyseTV](https://vysetv.cc/) | iOS Streaming | Movies / TV / Anime | Open source | [code](https://gitlab.com/ayman707-ux/vysetv) | No |
| [Vyla iGo](https://vyla.cc/products/go#how-to-install-on-ios-igo-for-iphone) | iOS Streaming | Movies / TV / Anime | Open source | [code](https://gitlab.com/vyla-entertainment/home) | No |
| [Kodi](https://kodi.tv/) | iOS Streaming | Movies / TV / Anime. Only the Kodi remote is on the App Store. | Other |  | Yes |
| [SkyStream](https://skystream.site/) | iOS Streaming | Movies / TV / Anime | Open source | [code](https://github.com/akashdh11/skystream) | No |
| [Shirox](https://shiroxapp.github.io/) | iOS Streaming | Movies / TV / Anime | TestFlight | [code](https://github.com/xibrox/Shirox) | Yes |
| [StrexoPlayer](https://strexoplayer.onrender.com/) | iOS Streaming | Video Player w/ Stremio Sync | TestFlight |  | No |
| [Zangetsu](https://zangetsu.online/) | iOS Streaming | Movies / TV / Anime / Stremio Addons | Open source | [code](https://github.com/Spyou/Zangetsu) | No |
| [Fly Stream](https://flystream.net/apps) | iOS Streaming | Movies / TV / Anime | Other |  | No |
| [Uriel](https://uriel-app.vercel.app/) | iOS Streaming | Movies / TV / Anime | Other |  | No |
| [NebuloIPTV](https://github.com/mongoosemonke504/NebuloIPTV) | iOS Streaming | Live Sports | Open source | [code](https://github.com/mongoosemonke504/NebuloIPTV) | No |
| [aDrama](https://adrama.app/) | iOS Streaming | Asian Drama | Other |  | No |
| [Ketsu](https://ketsu.app/download.html) | iOS Anime | Anime streaming | Other |  | No |
| [Tatakai](https://tatakai.app/) | iOS Anime | Extension-Based | Open source | [code](https://github.com/snozxyx/tatakai) | No |
| [AnymeX](https://anymex.vercel.app/) | iOS Anime | Anime streaming | Open source | [code](https://github.com/RyanYuuki/AnymeX) | No |
| [Otraku](https://github.com/lotusprey/otraku) | iOS Anime | AniList Apps | Open source | [code](https://github.com/lotusprey/otraku) | Yes |
| [YTKACE](https://github.com/itzzace/ytkace) | iOS YouTube Apps | Modded YouTube App | Tweak | [code](https://github.com/itzzace/ytkace) | Yes |
| [MaxTube](https://github.com/Mark02-2012/MaxTube) | iOS YouTube Apps | Modded YouTube App | Tweak | [code](https://github.com/Mark02-2012/MaxTube) | Yes |
| [YouProEXTRA](https://github.com/mrdrvt99/YouProEXTRA) | iOS YouTube Apps | YouTube IPA Builder | Tweak | [code](https://github.com/mrdrvt99/YouProEXTRA) | Yes |
| [uYouEnhanced](https://github.com/arichornlover/uYouEnhanced) | iOS YouTube Apps | Modded YouTube App | Tweak | [code](https://github.com/arichornlover/uYouEnhanced) | Yes |
| [YouMod](https://github.com/Tonwalter888/YouMod) | iOS YouTube Apps | Modded YouTube App | Tweak | [code](https://github.com/Tonwalter888/YouMod) | Yes |
| [Yattee](https://github.com/yattee/yattee) | iOS YouTube Apps | YouTube Player | Open source | [code](https://github.com/yattee/yattee) | Yes |
| [OpenYouTubeSafariExtension](https://github.com/BillyCurtis/OpenYouTubeSafariExtension) | iOS YouTube Apps | Add "Open In" Alert to Sideloaded YouTube Apps | Open source | [code](https://github.com/BillyCurtis/OpenYouTubeSafariExtension) | No |
| [Aidoku](https://aidoku.app/) | iOS Reading | Manga Reader. An App Store app named "Aidoku - Manga Reader" (id6822199630) is from an unrelated developer. | Open source | [code](https://github.com/Aidoku/Aidoku) | Yes |
| [JellyBook](https://github.com/JellyBookOrg/JellyBook) | iOS Reading | Ebook Reader | Open source | [code](https://github.com/JellyBookOrg/JellyBook) | No |
| [Fireside](https://firesidereader.com/) | iOS Reading | Ebook Reader | Other |  | No |

## 2. IPA sources

### 2a. AltStore-format feeds

These serve a Source File the splitter can read directly. App counts are from the live feeds on 2026-12-22.

| Feed | Apps | In Aggregate Repo |
| --- | ---: | --- |
| [AppTesters IPA Repo](https://repository.apptesters.org/) | 11,028 | Yes: `apptesters-org/AppTesters_Repo`, 10,740 Entries |
| [Neoncat-OG IPA Library](https://raw.githubusercontent.com/Neoncat-OG/TrollStore-IPAs/main/apps_altstore.json) ([TrollStore-IPAs](https://github.com/Neoncat-OG/TrollStore-IPAs)) | 286 | Yes: 1,803 Entries |
| [CyPwn IPA Library](https://ipa.cypwn.xyz/cypwn.json) | 210 | Yes: `ipa.cypwn.xyz` |
| [driftywinds' AltStore Repo](https://raw.githubusercontent.com/driftywinds/driftywinds.github.io/master/AltStore/apps.json) | 4 | Not as a Source (1 Entry mentions driftywinds) |
| [iTorrent Source](https://xitrix.github.io/iTorrent/AltStore.json) | 1 | iTorrent builds are there from `XITRIX` GitHub releases (13 Entries) |
| [Alan's Gigantic Repo](https://fastsign.dev/repo.json) ([FastSign](https://fastsign.dev/)) | 16,000+ | It is the Aggregate Repo |

Lists of more feeds: [TrollApps external repos](https://github.com/TheResonanceTeam/TrollApps/) and [ShrubLibrary](https://shrublibrary.pages.dev/) (an aggregator like fastsign).

### 2b. IPA libraries

Websites. Rows marked "feed above" also serve a feed from 2a; the others showed no AltStore-format feed link on their front page.

| Site | What it is |
| --- | --- |
| [ShrubLibrary](https://shrublibrary.pages.dev/) | IPA Repo Aggregator / Search Engine (links to many feeds) |
| [FastSign](https://fastsign.dev/) | Tweaked App Library (feed above) |
| [IPALibrary](https://ipalibrary.me/) | Tweaked Apps |
| [4PDA](https://4pda.to/forum/) | Tweaked Apps / Use Safari to Translate |
| [AppDB](https://appdb.to) | App Library |
| [iOSVizor](https://iosvizor.com/) | Tweaked Apps / Request |
| [iosBoom](https://iosboom.com/) | Tweaked App Library |
| [TrollStore-IPAs](https://github.com/Neoncat-OG/TrollStore-IPAs) | Tweaked Apps (feed above) |
| [CyPwn](https://ipa.cypwn.xyz/) | Tweaked Apps / AltStore (feed above) |
| [PlatinMods](https://platinmods.com/) | Tweaked Apps / Requires Sign-Up |
| [AppTesters](https://repository.apptesters.org/) | Tweaked Apps (feed above) |
| [IPA Archive](https://stuffed18.github.io/ipa-archive-updated) | App Archive / Search Engine |
| [Legacy Store](https://legacystore.app/) | Classic App Archives / Search |
| [iOSObscura](https://archive.org/details/iOSObscura) | Classic App Archives / Search |
| [ARM Store](https://armconverter.com/store/us) | Decrypted iOS Apps |
| [AnyIPA](https://anyipa.me/) | Decrypted iOS Apps |
| [Blatant's IPA Library](https://blatants.fyi/) | Tweaked Apps. Its Telegram channel is in the Aggregate Repo (34 Entries) |

### 2c. Telegram channels

The Aggregate Repo already reads 14 Telegram channels through `fastsign.dev/d/<id>/<handle>/…` (see [aggregate-repo.md](aggregate-repo.md)).

| Channel | What it is | In Aggregate Repo |
| --- | --- | --- |
| [Jayden’s IPAs](https://t.me/compiledipas) | Tweaked Apps | Yes, 2 Entries |
| [binnichtaktivsipas](https://t.me/binnichtaktivsipas) | Tweaked Apps | Yes, 6 Entries |
| [IPA Dark](https://t.me/ipa_dark) | Games | Yes, 163 Entries |
| [Scholars Lounge](https://t.me/thescholarslounge) | Tweaked Apps | Yes, 33 Entries |
| [iOSAppsFree](https://t.me/iOSAppsFree) | Tweaked Apps | No |
| [Rifty IPA Library](https://t.me/riftysipalibrary) | Tweaked Apps | Yes, 127 Entries |
| [MelonsIPAs](https://t.me/melonipas) | Tweaked Apps | No |
| [Cie's IPAs](https://t.me/ciesIPAs) | Tweaked Apps | Yes, 7 Entries |
| [Sa1y0miii](https://t.me/Sa1y0miii) | Tweaked Apps | Yes, 410 Entries |
| [Spy_G’s Vault](https://t.me/spyg_vault) | Tweaked Apps | Yes, 7 Entries |
| [GLESign](https://t.me/glesign) | Tweaked Apps / Games & Game Ports | Yes, 22 Entries |
| [TDMBest](https://t.me/tdmbest_ipas) | Game Ports | Yes, 54 Entries |
| [iOSDecrypted](https://t.me/+ZyDPcj76C99lNzQy) | Modded Social Media Apps | Yes, 597 Entries (as `iosdecrypted`) |
| [IPA Vault](https://t.me/ipavault) | Modded Social Media Apps | Yes, 193 Entries |
| [TubeVault](https://t.me/tubevault) | Modded YouTube Music & Spotify App Archive | Yes, 196 (via repo.ballermc.com) |

## 3. What already reaches us

Measured on 2026-12-22 against `https://fastsign.dev/repo.json` (16,157 Entries) and our published build of the same day (33 Sources, 4,482 Apps).

| Part of this list | Already in Alan's repo | Still missing |
| --- | --- | --- |
| [AltStore-format feeds](#2a-altstore-format-feeds) (5, not counting Alan's own) | 3 as our own Sources; the other 2 have most of their apps there through other Sources | No feed is wholly missing. 9 apps are missing, listed below |
| [IPA libraries](#2b-ipa-libraries) (17) | 5 directly; 2 more indirectly (IPALibrary and AppDB builds repackaged by Neoncat and swaggyP36000) | 9 websites with no feed, plus ShrubLibrary (unknown overlap) |
| [Telegram channels](#2c-telegram-channels) (15) | 13 | iOSAppsFree, MelonsIPAs |
| [Apps not on the App Store](#1b-not-on-the-app-store) (77) | 43 | 34 |

### Feeds, build by build

A build counts as present when Alan's repo has the same download URL, or the same bundle ID and version.

| Feed | Apps | Builds | Builds present | Apps present | Newest build present | Our Source |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| AppTesters | 800 | 11,032 | 10,758 (97.5%) | 799 | 792 | `apptesters-ipa-repo`: 10,754 Entries |
| Neoncat-OG | 286 | 286 | 279 (97.6%) | 285 | 279 | `neoncat-og-trollstore-ipas`: 1,803 Entries (older builds the feed has since dropped) |
| CyPwn | 180 | 210 | 204 (97.1%) | 174 | 173 | `cypwn-ipa-library`: 302 Entries |
| driftywinds | 4 | 4 | 3 | 3 | 3 | None: the 3 arrive through other Sources |
| iTorrent | 1 | 30 | 4 | 1 | 1 | None: the newest build arrives from `XITRIX/iTorrent` GitHub releases, in the `github-xitrix` **Developer Source** |

Apps in these feeds that Alan's repo does not have at all:

- AppTesters: VSCO (`co.visualsupply.cam`)
- Neoncat-OG: VSCOPremium (`co.visualsupply.cam`)
- CyPwn: Whitelist, WDBFontOverwrite, KillMyOTA, BeReal 0.31.0, SharkMessenger 388.0, StarVPN 3.6.0
- driftywinds: Elgato Stream Deck Mobile (`com.elgato.streamdeck-ios`)

The rest of the gap is lag: 274 older AppTesters builds are missing, and Alan's repo lacks the newest build of 7 AppTesters apps, 6 Neoncat apps and 1 CyPwn app.

### IPA libraries

| Library | Reaches us? |
| --- | --- |
| AppTesters, TrollStore-IPAs (Neoncat), CyPwn, FastSign, Blatant's | Yes, as our own Sources (Blatant's through its Telegram channel) |
| IPALibrary | Indirectly: 108 Entries credit it, repackaged by Neoncat and swaggyP36000 |
| AppDB | Indirectly: 568 Entries credit it, repackaged by Neoncat and swaggyP36000 |
| ShrubLibrary | Unknown: it is an aggregator of other feeds, like fastsign |
| 4PDA, iOSVizor, iosBoom, PlatinMods, IPA Archive, Legacy Store, iOSObscura, ARM Store, AnyIPA | No. None publishes a feed; they would need scraping |

### Apps not on the App Store that are still missing (34)

**On GitHub, ready to read (17).** Each publishes `.ipa` files on GitHub. Newest IPA as of 2026-12-22:

| App | Repository | Newest IPA release |
| --- | --- | --- |
| Tether | `viktor-svirsky/tether` | v1.16.1, 2026-12-19 |
| Ferry | `c12n/ferry` | v1.4.0, 2026-12-20 |
| PikaTorrent | `G-Ray/pikatorrent` | v0.15.0, 2026-01-11 |
| Minis | `OpenMinis/OpenMinis` | ios-v1.17-beta-build16, 2026-12-13 |
| Swipterm | `swipt-automation/Swipterm` | nightly, 2026-12-21 |
| PureKFD | `Lrdsnow/PureKFD` | 6.0.2, 2024-11-23 |
| Palladium | `tfourj/Palladium` | v1.5.2, 2026-12-08 |
| SNMessenger | `NguyenASang/SNMessenger` | v2.0.0, 2025-07-29 |
| BeatBoss | `TheVolecitor/BeatBoss` | 2.0.8, 2026-12-21 |
| SkyStream | `akashdh11/skystream` | v2.9.0, 2026-10-17 |
| Zangetsu | `Spyou/Zangetsu` | v2.3.8.1, 2026-12-11 |
| NebuloIPTV | `mongoosemonke504/NebuloIPTV` | V3.3.0, 2026-12-18 |
| Tatakai | `snozxyx/tatakai` | v6.4.7, 2026-12-07 |
| AnymeX | `RyanYuuki/AnymeX` | v3.2.3, 2026-12-20 |
| JellyBook | `JellyBookOrg/JellyBook` | v1.4.2, 2026-10-26 |
| Uriel | `Uriel-App/Uriel` | v1.1.2, 2026-04-27 (its website links to the GitHub release) |
| Ketsu | `appketsu/KETSU-IPA` | `KETSU.ipa` committed to the repository, replaced in place (its website links there) |

**On GitHub, but no IPA in the releases (5):** nxnative, iSponsorBlock, SponsorBlock for YT Music, SCInsta, OpenYouTubeSafariExtension. The tweaks among them ship as `.deb` or `.dylib` to inject, and some already come baked into other builds (uYouEnhanced includes iSponsorBlock).

**Only from the developer's own website or TestFlight (12):** PairVPN Hotspot, raincord, Eclipse, Shimu, Stremio Origin, Shiopa Mobile, VyseTV, Vyla iGo, StrexoPlayer, Fly Stream, aDrama, Fireside.

## What this means for this repo

- Alan's repo already carries almost everything on this list that has a feed: 97% or more of the builds in AppTesters, Neoncat and CyPwn, and 13 of the 15 Telegram channels.
- Adding those feeds as direct Sources would only close the lag and pick up 9 apps.
- The biggest real gain is the 17 apps that publish IPAs on GitHub. A GitHub Collector could read them straight from the developers.
- Many libraries and channels here redistribute tweaked or decrypted copies of commercial apps. Developer-published feeds and open-source releases carry the least risk for a public Source.

## Specs

The [roadmap](../.scratch/roadmap.md) turns this page into specs, in order:

- [feed-collector](../.scratch/feed-collector/spec.md): read AltStore-format feeds ourselves, starting with the four that have gaps, then every feed the **Aggregate Repo** reads.
- [github-collector](../.scratch/github-collector/spec.md): read the 17 GitHub apps above.
- [leave-aggregate-repo](../.scratch/leave-aggregate-repo/spec.md): compare coverage, then make the **Aggregate Repo** optional.
- [contributing](../.scratch/contributing/spec.md): let anyone add a **Source**, including Telegram channels and websites, which are recorded here and read through a **Bridge**.
- Telegram channels and websites without a feed are never read by this repository. [telegram-bridge](../.scratch/telegram-bridge/spec.md) and [website-bridge](../.scratch/website-bridge/spec.md) describe separate projects that would publish them as feeds.

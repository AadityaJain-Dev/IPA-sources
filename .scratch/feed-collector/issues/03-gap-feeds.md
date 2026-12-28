# 03: Measure, then add the four feeds with gaps

Status: done
Blocked by: 02

Spec: [../spec.md](../spec.md), *Which feeds*

- Measure first. Run `npm run seed:download` (or private-state/05's copy from the **Backend**), then two trial builds with `--budget 0` from the same state:
  - one with `feeds.json` as it is
  - one with the four feeds added: AppTesters, Neoncat-OG, CyPwn, driftywinds

  The report's "IPAs never tried before this run" shows the new IPA URLs (new **Facts keys**) the four feeds bring. Record both numbers, per host, in `PR.md`.
- Add the four to `feeds.json`:
  - under their existing `sources.json` slugs (`apptesters-ipa-repo`, `neoncat-og-trollstore-ipas`, `cypwn-ipa-library`)
  - driftywinds under a new slug from `suggestSlug` that passes the slug rules
- Compare the two trial builds' Source Files. Every **Facts key** published in a **Source** before is still in that **Source**.
- If the four bring more than 1,000 new IPA URLs, leave them out of `feeds.json` in this pull request. Say in `PR.md` that the maintainer seeds them locally first (contributing's decision 15).
- `docs/design.md` *Feeds*: list the four feeds and the date they were added.

**Acceptance**

- `PR.md` holds the measured count of new IPA URLs, per host.
- With `--budget 0`, the trial build lists VSCO, VSCOPremium, the 6 CyPwn apps and Elgato Stream Deck Mobile in their **Sources** (as Unverified until read).
- The comparison shows no published **Facts key** in a different **Source**.
- `npm test` passes, including the real `feeds.json` check.

## Comments

### 2026-12-28: the iTorrent feed

`https://xitrix.github.io/iTorrent/AltStore.json` (1 app) is a feed we found that `feeds.json` doesn't list. Its newest build already arrives from `XITRIX/iTorrent` GitHub releases in the `github-xitrix` **Developer Source**, and its older builds would arrive in the same Source when the feed is added. Add it with the other four, unless the slug check shows it would start a second Source for the same app; in that case, note it here and leave it out.

### 2026-12-28: AppTesters URLs are percent-encoded differently

`source:check` found that the AppTesters feed writes `%40` where the published download URLs have `@`, so all 11,098 of its URLs count as never read. The build's **Facts key** would likely treat them as new too and list builds twice (not confirmed). Settle this before adding the feed.

### 2026-12-28: `%40` fixed in `parseFeed`; dates still differ

`parseFeed` now turns `%40` into `@` in GitHub release links. Measured before the fix: 10,824 of AppTesters' 11,100 URLs match `repo.json` that way, 276 are only in the feed. The feed's copy wins, so adding it changes the date (by a day or more) on 478 paired builds and the name on 11. Check those in this step's trial build.

### 2026-12-28: four feeds added

AppTesters, CyPwn, Neoncat-OG and iTorrent are in `feeds.json`. `--budget 0` trial builds from one state: 338 new IPA URLs (328 on github.com, 10 on ipa.cypwn.xyz), under the 1,000 limit. 150 builds are added and no **Facts key** moves to another **Source**. One Neoncat-OG build is replaced by the feed (ApolloPatcher 1.15.11: the 0.0.6 file gives way to 0.0.9, same version and build number). Dates change on 742 builds and names on 110; the maintainer accepted this.

driftywinds is left out: `source:check` refuses a new slug because 3 of its 4 Entries are in the `ramramzz` **Source**, and under that slug its one new app (Elgato Stream Deck Mobile) would be published there for good. The maintainer decides in step 05.

### 2026-12-28: CyPwn taken out

The pull request's check ran on GitHub Actions, where `ipa.cypwn.xyz` answered 403, so the daily run could not read it either. It answers from the maintainer's network. We don't work around a refusal: CyPwn is not in `feeds.json`, and its builds keep arriving through the **Aggregate Repo**.

A trial without it: 303 new IPA URLs, 114 builds added, nothing removed or replaced. Dates change on 481 builds (478 AppTesters, 3 iTorrent) and names on 71 (8 spelled differently by AppTesters, 63 labelled because another app of the same name arrives).

### 2026-12-28: CyPwn put back, on watch

The 403 may be temporary or hit one address only. Watch at least three *Publish sources* runs on different days (the run report lists failed inputs). If `feed:cypwn-ipa-library` fails in all of them, take it out of `feeds.json`.

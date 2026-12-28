# IPA-sources

Splits **Alan's Gigantic Repo** ([fastsign.dev](https://fastsign.dev)) and a few added AltStore feeds into **one source per upstream Source**: one per Telegram channel, app repository, website or developer. Your sideloading app then shows who publishes each app, and you add only the Sources you trust. Every build gets a short **Facts Summary** read from the IPA itself.

The files are rebuilt every day by GitHub Actions and served at <https://ipa-sources.aadityajain.dev>.

> **Disclaimer:** every app and download link comes from third-party Sources. This project doesn't host IPAs and doesn't vouch for any Source. Which Sources to trust is your decision.

## Features

**Choose who you trust**

- One Source per publisher, with its own name, picture and description, at a URL that never changes.
- A **Trust Level** per Source, with the reason for it.
- An index page to filter and sort Sources, then copy the ones you pick.

**Know what you install**

- Facts read from the IPA itself: tweaks and their versions, the real bundle ID, minimum iOS, devices and App IDs used.
- Warnings for builds that are unverified, damaged or listed under a changed bundle ID.
- Differently tweaked builds of one app are listed apart, so updates stay with the tweak you chose.

**Nicer in your Store**

- App icons, tint colours, categories and App Store screenshots filled in where a Source gives none.
- Ads and promo lines stripped from descriptions.
- Versions always newest first, and every app checked so that one bad entry can't break a Source.

**Stays up to date**

- Rebuilt daily, from Alan's repo and from other AltStore feeds added by pull request.
- A build stays listed after its Source drops it, while the file could still be read.
- A Source that hasn't been read for 14 days is marked "Not updated since".

## Using the sources

1. Open the [index page](https://ipa-sources.aadityajain.dev) and filter the list by type, Trust Level, unverified downloads, size or name.
2. Tick the Sources you trust and copy the list (one URL per line).
3. Add them to your Store app. BariStore can bulk-import up to 500 URLs at once; other apps take one at a time.

Each Source File lives at `https://ipa-sources.aadityajain.dev/sources/<slug>.json`. Its URL and `identifier` never change.

### Reading a Facts Summary

Warnings come first, then the facts:

| Line | Meaning |
|---|---|
| Tweaks | The tweaks added to the app, with a version where the tweak states one. "none" means unmodified. |
| Bundle ID | The ID the app has once installed. It would replace an installed app with the same one. |
| iOS | Minimum iOS and devices, then the App IDs the install uses if more than 1 (a free Apple ID gets 10 every 7 days). |
| ✔ Verified from the IPA | The facts were read from the IPA. |
| ✔ Partly verified (file list only) | The IPA's `Info.plist` couldn't be read; lines marked "(Source says)" come from the Source. |

Warnings:

- **⚠ Not yet verified**: the IPA hasn't been read; everything comes from the Source.
- **⚠ Could not be verified**: the download failed 3 times. It's retried weekly.
- **⚠ Unchecked**: the `Info.plist` is packed in a way this project doesn't read.
- **⚠ Damaged zip**: the IPA's zip index is wrong. It may not install.
- **⚠ Listed under a changed bundle ID**: a Variant with a derived ID (see below).

### Which Store app?

Some Sources list several tweaks of the same app. Each (a **Variant**) is published as its own app: one keeps the real bundle ID, the others get a derived one such as `com.burbn.instagram.instarocketcracked-nowesr1`.

| Store | Works? |
|---|---|
| **Feather**, **Ksign**, **BariStore** | ✅ Every Variant shows and installs. Feather and BariStore track updates per Variant. |
| **SideStore** | ⚠️ For derived IDs, turn off *Settings → Advanced → User Customizations → Bundle Identifier Check*. |
| **AltStore** | ⚠️ Only the main Variant of each app installs. |

More in [docs/store-compatibility.md](docs/store-compatibility.md). Builds are labelled "(TrollStore)", "(iPad)" or "(Apple TV)" where it applies; none are filtered out.

## Contributing

Report a bug, fix the code, add a feed or point out what has none: see [CONTRIBUTING.md](CONTRIBUTING.md).

## How it works

1. Download `repo.json` and the feeds in [`feeds.json`](feeds.json). If `repo.json` is broken or shrank by more than half, nothing is published that day.
2. Assign each **Entry** to a **Source** by its download link ([`sources.json`](sources.json)), else to a **Developer Source** (a GitHub owner), its feed, or **Unclassified**.
3. Read each new IPA with small partial downloads. Results are saved, so each is read only once.
4. Group Entries into **Apps** and **Variants**, each with a permanent **Variant ID**.
5. Write one Source File per Source and the index page to the `publish` branch.

The design record is [docs/design.md](docs/design.md), the vocabulary [GLOSSARY.md](GLOSSARY.md), and the reasons for the big decisions [docs/adr/](docs/adr/).

## Repository layout

| Path | What |
|---|---|
| `config.json` | Settings: URLs, IPA-reading limits, pass budgets, library ignore list, maker names |
| `sources.json` | Source mapping, maintained by hand |
| `feeds.json` | AltStore feeds added by pull request ([rules](docs/design.md#feeds)); private feeds are not read yet |
| `trust.json` | [Trust Level](docs/design.md#trust-levels) per Source, maintained by hand |
| `variant-overrides.json` | Manual merges and splits of [Variants](docs/design.md#variants) |
| `wanted/` | Wanted Lists of places with no feed yet ([format](docs/design.md#wanted-lists)) |
| `icons/` | Saved Source pictures |
| `src/`, `scripts/`, `test/` | Code and tests |
| `.github/` | Daily publish, pull request tests, token monitor, issue forms |
| `deploy/wrangler.jsonc` | Cloudflare Worker config |
| `docs/` | ADRs, Store research, data notes, GitHub limits |
| `.scratch/` | Local issue tracker: open work, roadmap and `closed.md` |

The `publish` branch is written only by the workflow. The data the runs collect lives in a private repository, the **Backend** ([ADR-0005](docs/adr/0005-private-state-public-code.md)).

## Running it

Requires **Node.js 22 or newer**. The only packages are development dependencies for the index page; run `npm ci` before testing or building.

```sh
npm ci
npm test               # fast tests
npm run test:all       # every test, the slow git and build tests too
npm run icons:check    # compare saved Source Icons with the current pictures
npm run build          # one full run
npm run build -- --out .cache/trial --budget 40   # small local trial
npm run seed           # read every IPA; resumable
npm run seed:upload    # merge the seed results into the Backend
npm run seed:download  # merge the Backend into .cache/_state/
```

### Running the seed

The seed reads every IPA on your own computer (several hours) and saves the results to the **Backend**. You need Node.js 22 and Git with `user.name`, `user.email` and a login that can write to the **Backend**. No `npm ci` is needed.

1. Clone this repository (or `git pull`).
2. In a `.env` file in the repository folder (git ignores it), or as environment variables, set the value of the `BACKEND_REPO` secret:

   ```ini
   BACKEND_REPO=owner/name
   ```

   If your HTTPS login can't see the **Backend** (you use SSH), also set `BACKEND_DIR` to your own clone of it, for example `BACKEND_DIR=../backend-clone` (relative to the repository folder, `/` on Windows too, no `~`, no SSH host aliases). Use that clone for nothing else; `git -C ../backend-clone ls-remote origin` must work without prompting.

   Otherwise check your login: `git ls-remote https://github.com/OWNER/NAME.git` must list `refs/heads/main`.

3. Run `npm run seed`. It must first say `Merged N IPA records from the Backend`; if it can't merge, stop and fix that, or it may read everything again. It saves after every IPA, so after any interruption run it again.
4. Run `npm run seed:upload`. To upload while some IPAs are still unread, use `node src/cli.js seed-upload --force`.

Results are kept in `.cache/_state/`, and `.cache/seed-report.md` shows what is left and why. A host that gives no answer is skipped for a week; on another network or a VPN, run `npm run seed -- --recheck-hosts`. For a clean re-read, delete `.cache/_state/ipa-facts/` and pass `--no-download`. To continue on another computer, upload with `--force` and run the seed there.

| Message | Do this |
|---|---|
| `git clone` or `git fetch` failed, `Could not push the state` | Check the network and that your login can write to the **Backend**. |
| `is a clone of another repository` | `BACKEND_REPO` changed: delete `.cache/backend`. |
| `BACKEND_DIR has uncommitted changes` or `commits that were never pushed` | Commit and push yours, or discard them in that clone. What an interrupted upload read is still in `.cache/_state/`. |
| `npm kept --part for itself` | Run `node src/cli.js seed --part 1/2` (or `seed-upload`). |
| `The Backend has no variants.json` | `BACKEND_REPO` names the wrong repository. |
| `The Variant registry changed while this run was using it` | The daily run pushed at the same moment: upload again. |

#### Splitting the seed across two computers

Two computers on different networks can each read half. Do steps 1 and 2 on both, with the same code version. Then:

1. Computer 1 runs, and computer 2 does the same with `2/2` (they can run at once):

   ```sh
   npm run seed -- --part 1/2
   npm run seed:upload -- --part 1/2
   ```

2. When **both** have uploaded, run the same two commands on each again, for the work they share.
3. For what one network couldn't reach, run `npm run seed` and `npm run seed:upload` without `--part` on the better one.

### Setting up Cloudflare

The site is a static-assets Worker, built by Workers Builds from the `publish` branch.

1. In *Workers & Pages*, create a Worker named `ipa-sources` (as in [`deploy/wrangler.jsonc`](deploy/wrangler.jsonc)) connected to this repository.
2. In *Settings → Build*: no build command, deploy command `npx wrangler deploy`; production branch `publish`, preview builds off.
3. In *Settings → Domains & Routes*, add the custom domain.

### Custom domain

`baseURL` in `config.json` is `https://ipa-sources.aadityajain.dev`. Changing it changes every Source URL, so users have to add their Sources again. `identifierPrefix` must never change, even though it still names GitHub: Stores link installed apps to it.

## License

[GPL-3.0](LICENSE)

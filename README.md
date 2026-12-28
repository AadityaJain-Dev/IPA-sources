# IPA-sources

Splits **Alan's Gigantic Repo** ([fastsign.dev](https://fastsign.dev), `repo.json`) into **one source per upstream Source**: one per Telegram channel, app repository or website. Your sideloading app then shows who really publishes each app, and you add only the Sources you trust. Every build also gets a short **Facts Summary**, read from the IPA itself: its tweaks, bundle ID, minimum iOS and supported devices, plus any warnings.

The files are rebuilt every day by GitHub Actions and published to the `publish` branch. A Cloudflare Worker serves its `site/` folder as static files at <https://ipa-sources.aadityajain.dev>.

> **Status:** running. The first full IPA read finished on 2026-12-22 (18,135 IPAs read), the workflow updates every Source daily, and the site has been live at <https://ipa-sources.aadityajain.dev> since 2026-12-22. The design record is [`docs/design.md`](docs/design.md).

> **Disclaimer:** every app and download link comes from third-party Sources through the Aggregate Repo. This project doesn't host IPAs and doesn't vouch for any Source. Which Sources to trust is your decision.

## Using the sources

1. Open the index page: <https://ipa-sources.aadityajain.dev>. Narrow the list by type, Trust Level, unverified downloads, size or name; a filtered view can be shared by its address.
2. Tick the Sources you trust and copy the generated list (one URL per line).
3. Add them to your Store app. BariStore can bulk-import up to 500 URLs at once. Other apps take one URL at a time.

Each Source File lives at `https://ipa-sources.aadityajain.dev/sources/<slug>.json`. Its URL and `identifier` never change.

### Reading a Facts Summary

Warnings come first, then the facts, each only when it applies:

| Line | Meaning |
|---|---|
| Tweaks | The tweaks added to the app, with a version where the tweak states one. Libraries that only another tweak uses are left out. "none" means the app is unmodified. |
| Bundle ID | The ID the app has once installed. It would replace an installed app that has the same one. |
| iOS | The minimum iOS and the devices, then the number of App IDs the install uses when it is more than 1. A free Apple ID gets 10 App IDs every 7 days. |

Tweak versions are filled in bit by bit as the daily runs read them. Until then a build lists every tweak library by name, without one.

The last line says how much was checked in the IPA:

| Last line | Meaning |
|---|---|
| ✔ Verified from the IPA | The facts above it were read from the IPA. |
| ✔ Partly verified from the IPA (file list only) | Tweaks and the App ID count come from the IPA. The IPA's `Info.plist` couldn't be read, so lines marked "(Source says)" come from the Source. |

A build without either line wasn't checked. Its first line says why:

| First line | Meaning |
|---|---|
| ⚠ Not yet verified | The IPA hasn't been read yet. Everything comes from the Source. |
| ⚠ Could not be verified (…; rechecked weekly) | The download failed 3 times (for example a 404 or a file that isn't an IPA). It's tried again every week. |

Other warnings:

- **⚠ Unchecked**: the IPA's `Info.plist` is packed in a way this project doesn't read (LZMA, seen in one TrollStore Source), so the build is only partly verified.
- **⚠ Damaged zip**: the IPA's zip index is wrong, as in some patched builds. It may not install.
- **⚠ Listed under a changed bundle ID**: this is a Variant with a derived ID, which not every Store installs as it is (see below).

### Which Store app?

Some Sources list several different tweaks of the same app, for example a dozen YouTube tweaks. Each tweak (a **Variant**) is published as its own app. One Variant per app keeps the app's real bundle ID; the others get a derived one such as `com.burbn.instagram.instarocketcracked-nowesr1`.

| Store | Works? |
|---|---|
| **Feather**, **Ksign**, **BariStore** | ✅ Every Variant shows and installs. Feather and BariStore track updates per Variant. Feather and Ksign also show older versions. |
| **SideStore** | ⚠️ Turn off *Settings → Advanced → User Customizations → Bundle Identifier Check* to install Variants that have a derived ID. The main Variant always installs. |
| **AltStore** | ⚠️ Only the main Variant of each app installs. Others fail with "bundle ID does not match", and AltStore has no setting to allow them. |

More detail is in [docs/store-compatibility.md](docs/store-compatibility.md).

Builds whose Source says they need TrollStore or a jailbreak are labelled "(TrollStore)". Builds without iPhone support are labelled "(iPad)" or "(Apple TV)". All of them are kept.

## Contributing

Report a bug, fix the code, add a feed or point out what has none: see [CONTRIBUTING.md](CONTRIBUTING.md).

## How it works

1. Download `repo.json`. If it's broken or shrank by more than half, nothing is published that day.
2. Remove the aggregator's ad, promo line and own app.
3. Assign each **Entry** to its **Source** by where its download link points, using [`sources.json`](sources.json). Entries that link to an app's own GitHub releases go to a **Developer Source**, one per GitHub owner and named after the developer. The rest go to the **Unclassified** Source.
4. Read each new IPA's file list and `Info.plist` with small partial downloads (about 0.4 MB per IPA). Results are saved, so each IPA is read only once.
5. Group Entries into **Apps** (by real bundle ID) and **Variants** (by what is injected into the IPA). Give each Variant a permanent **Variant ID**.
6. Write one Source File per Source, plus `index.json` and the index page (`index.html` with its stylesheet and scripts), and commit them to the `publish` branch.

The vocabulary is in [GLOSSARY.md](GLOSSARY.md). The reasons behind the big decisions are in [docs/adr/](docs/adr/). The data facts are in [docs/aggregate-repo.md](docs/aggregate-repo.md).

## Repository layout

| Path | What |
|---|---|
| `config.json` | Settings: Aggregate Repo URL, `baseURL`, `identifierPrefix`, IPA-reading limits, pass budgets, library ignore list, maker names |
| `sources.json` | Source mapping, maintained by hand: slug, name, kind, matching rules |
| `variant-overrides.json` | Manual merges and splits of [Variants](docs/design.md#variants), maintained by hand |
| `trust.json` | Trust Level per Source, maintained by hand: `trusted`, `standard` (also when not listed) or `caution` with a one-line reason |
| `feeds.json` | AltStore feeds added by pull request: Source slug → feed URL, or `"private"`. Private feeds are not read yet ([rules](docs/design.md#feeds)) |
| `wanted/` | Wanted Lists: GitHub repositories, Telegram channels and websites that have no feed yet. Never fetched ([format](docs/design.md#wanted-lists)) |
| `icons/` | Saved Source pictures, `<slug>.png` or `.jpg`. The build downloads Developer Sources' GitHub avatars itself; a Source without a picture gets a generated tile. Each saved file's origin is in `sources.json` (`iconFrom`) |
| `src/`, `test/` | Code and tests (`npm test`; the slow ones are in `test/slow/`, `npm run test:all` runs everything). The index page is in `src/page/` |
| `.github/workflows/publish.yml` | Daily build and publish |
| `.github/workflows/test.yml` | Tests every pull request, read-only, without secrets |
| `CONTRIBUTING.md`, `CONTRIBUTING-AGENTS.md`, `.github/ISSUE_TEMPLATE/` | The guides for contributors and their agents, and the issue forms |
| `deploy/wrangler.jsonc` | Cloudflare Worker config, copied to the `publish` branch root by every build |
| `docs/` | ADRs, Store research, data notes, GitHub limits |
| `.scratch/` | Open specs, tickets and parked ideas, plus `closed.md` (local issue tracker) |

The `publish` branch is written only by the workflow. It holds the public site in `site/` (`index.html` with `styles.css`, `app.js`, `logic.js` and `favicon.svg`, `index.json`, `sources/`, `icons/`, and `app-icons/` when an app uses one) and `wrangler.jsonc`, copied from [`deploy/`](deploy/) on `main`, which tells Cloudflare what to serve. The data the runs collect (the IPA facts store, the Variant registry, cached Developer Source avatars, and the hosts GitHub Actions couldn't reach) is kept in a private repository (the **Backend**), which the workflow reaches with the repository secrets `BACKEND_REPO` and `BACKEND_TOKEN`, and the local seed commands with your own git login ([ADR-0005](docs/adr/0005-private-state-public-code.md)).

## Running it

Requires **Node.js 22 or newer** (see `.nvmrc`). The only packages are development dependencies for the index page: Tailwind CSS (`tailwindcss`, `@tailwindcss/cli`) and the Lucide icons (`lucide-static`). Install them with `npm ci` before testing or building; `seed` and the upload and download commands work without them.

```sh
npm ci                 # install the packages from package-lock.json
npm test               # run the fast tests (about 10 seconds)
npm run test:all       # run every test, the slow git and build tests too (about 4 minutes)
npm run icons:check    # compare each saved Source Icon with the Source's current picture (report only)
npm run build          # one full run: fetch, inspect up to the per-run limit, write output
npm run seed           # read every IPA with no per-run limit (several hours); resumable, and can be split
npm run seed:upload    # merge the seed results into the private repository and push (see "Running the seed")
npm run seed:download  # merge the private repository's results into .cache/_state/
npm run build -- --out .cache/trial --budget 40   # a small local trial: 40 IPA reads, output under .cache/
```

`npm run seed` saves after every IPA. If your internet drops, a host blocks you, or you press Ctrl+C, run it again and it continues where it stopped.

The **Entry** archive (every **Entry** ever collected, `.cache/_state/entry-archive/`) moves with the facts store in both directions, and the seed also reads the IPAs of **Entries** that only the archive still has. Every `npm run seed` starts by merging the **Backend**'s IPA facts into the local ones, so nothing it already knows is read again, unless its facts are from an older facts version (offline, it says so and continues from the local facts). It needs `BACKEND_REPO` for that ([Running the seed](#running-the-seed)). `npm run seed -- --no-download` skips the merge. For a clean re-read, delete `.cache/_state/ipa-facts/` and pass `--no-download`.

Where the seed keeps its results (all under `.cache/` in the repository folder, which is hidden and never committed):

- `.cache/seed-report.md`: written at the end of every seed run. It shows how many IPAs are ok, damaged, failed, unreadable or never tried, which hosts still have work left, and every failed IPA with its reason.
- `.cache/_state/ipa-facts/`: the facts store, one line per IPA download URL with everything read from it, in 16 files. An older `ipa-facts.jsonl` is moved into the folder by the next `seed`.
- `.cache/_state/hosts.json`: hosts that gave no answer at all in a run while the internet worked. They are skipped for a week. On another network or a VPN, run `npm run seed -- --recheck-hosts` to try them now.

A broken IPA is tried 3 times (a day or two apart), then marked unreadable and checked again once a week. An IPA whose zip index is damaged is still published, with a "⚠ Damaged zip" line in its description. One packed with LZMA is published as "Unchecked".

Some internet providers block GitHub's download host (`release-assets.githubusercontent.com`) or `files.catbox.moe`. The seed then marks the host unreachable after 3 tries and skips it for a week. A host that answered earlier in the same run and then stops is only skipped until the next run. Finish on another network or a VPN with `npm run seed -- --recheck-hosts`, or let the daily workflow read what's left.

### Running the seed

The seed reads every IPA on your own computer (several hours) and saves the results to the private repository, the **Backend**. You need Node.js 22 or newer, and Git (on Windows, Git for Windows) with `user.name` and `user.email` set and a GitHub login, or an SSH key (step 3), that can write to the **Backend**. No `npm ci` is needed.

In PowerShell, replace `OWNER/NAME` with the **Backend** repository (the value of the `BACKEND_REPO` secret):

1. Get the code (or `git pull` in an existing clone):

   ```powershell
   git clone https://github.com/AadityaJain-Dev/IPA-sources.git
   ```

   ```powershell
   cd IPA-sources
   ```

2. Tell the seed commands where the **Backend** is. This writes a `.env` file, which git ignores:

   ```powershell
   Set-Content -Path .env -Value 'BACKEND_REPO=OWNER/NAME' -Encoding ascii
   ```

   An environment variable works too, and wins over `.env`: `$env:BACKEND_REPO = 'OWNER/NAME'`. On Linux the line is `echo 'BACKEND_REPO=OWNER/NAME' > .env`.

3. **Optional: use your own clone of the Backend (SSH).** Without this step the seed makes its own clone over HTTPS with your git login. If that login cannot see the **Backend** and you use SSH, point `BACKEND_DIR` at a clone of it that you made yourself, for example in a folder next to this one. A relative path starts at the repository folder. Use `/` on Windows too; `~` is not expanded.

   On Windows (PowerShell):

   ```powershell
   Add-Content -Path .env -Value 'BACKEND_DIR=../backend-clone' -Encoding ascii
   ```

   On Linux:

   ```sh
   echo 'BACKEND_DIR=../backend-clone' >> .env
   ```

   `.env` then holds both lines:

   ```ini
   BACKEND_REPO=owner/name
   BACKEND_DIR=../backend-clone
   ```

   - The clone's `origin` is used as it is, and must be that repository on `github.com`: `git@github.com:owner/name.git`, `ssh://git@github.com/owner/name.git` or the HTTPS URL. A host alias from `~/.ssh/config` is not accepted.
   - Check it with `git -C ../backend-clone ls-remote origin`. It must list `refs/heads/main` without asking for anything (load your key into the SSH agent if it asks for a passphrase). Then skip step 4.
   - Use that clone for the seed only. Each seed command sets its `main` branch and files to what the **Backend** holds. It stops instead if the clone has uncommitted changes, or commits that were never pushed.
   - The seed's commits there carry the `user.name` and `user.email` git uses in the repository folder (its own setting, else your global one).

4. Check that your git login reaches it. A sign-in window may open; the command must list `refs/heads/main`:

   ```powershell
   git ls-remote https://github.com/OWNER/NAME.git
   ```

5. Run the seed. Before the first progress line it must say `Merged N IPA records from the Backend (now M).` If it says `Could not merge`, or that the **Backend** has no IPA records yet, stop it with Ctrl+C and fix that first, or it may read everything again.

   ```powershell
   npm run seed
   ```

   It saves after every IPA, so after any interruption run the same command again.

6. Upload the results when it ends with nothing left to read:

   ```powershell
   npm run seed:upload
   ```

   It ends with `Uploaded: the Backend now holds N IPA records.` To upload while some IPAs are still unread, add `--force`:

   ```powershell
   node src/cli.js seed-upload --force
   ```

What the upload can say, and what to do:

| Message | Do this |
|---|---|
| `BACKEND_REPO is not set`, or `must be owner/name` | Repeat step 2. |
| `git clone …` or `git fetch …` failed | Repeat step 4 (with `BACKEND_DIR`, the check in step 3); check the network and the login. |
| `Could not push the state` | Check that your login can write to the **Backend**, then run the upload again. |
| `is a clone of another repository` | `BACKEND_REPO` changed: delete `.cache\backend`. |
| `BACKEND_DIR names a folder that does not exist`, or `is not a git clone` | Correct the path in `.env`; it starts at the repository folder. |
| `BACKEND_DIR is not a clone of the repository BACKEND_REPO names` | Point it at your clone of the **Backend**, and check its `git -C ../backend-clone remote -v`. |
| `BACKEND_DIR has uncommitted changes` | Commit and push yours, or discard them with `git -C ../backend-clone reset --hard` and `git -C ../backend-clone clean -fd`. If an upload was stopped half way they are its own: discard them, what it read is still in `.cache/_state/`. |
| `BACKEND_DIR has commits that were never pushed` | Push them, or drop them with `git -C ../backend-clone reset --hard origin/main`. |
| `IPAs were never attempted` | Run `npm run seed` again, or use `--force`. In a split seed, give both commands the same `--part`. |
| `--part must be i/n` | Give this computer's number and the number of computers, such as `--part 1/2`. |
| `npm kept --part for itself` | The `--` was lost. Run `node src/cli.js seed --part 1/2` (or `seed-upload`) instead. |
| `The Backend has no variants.json` | `BACKEND_REPO` names the wrong repository, or the **Backend** was never filled. |
| `The Variant registry changed while this run was using it` | The daily run pushed at the same moment. Run the upload again. |

#### Splitting the seed across two computers

Two computers on different networks can each read half, so a long seed finishes about twice as fast. Call them computer 1 and computer 2. On **each**, do steps 1 to 4 above. Both must run the same version of the code, so on an existing clone run `git pull` on both before you start.

Each command takes this computer's number: `1/2` means computer 1 of 2.

**Round 1.** The two computers can run at the same time. Before the first progress line each must say `Merged N IPA records from the Backend`, as in step 5.

On computer 1:

```powershell
npm run seed -- --part 1/2
```

```powershell
npm run seed:upload -- --part 1/2
```

On computer 2:

```powershell
npm run seed -- --part 2/2
```

```powershell
npm run seed:upload -- --part 2/2
```

**Round 2.** Start it only when **both** computers have uploaded (`Uploaded: …` or `Nothing to push: …`). Each now gets the other's IPA facts and reads its half of what they share (tweak files, settings bundles, extensions, icons). It reads few IPAs or none.

On computer 1:

```powershell
npm run seed -- --part 1/2
```

```powershell
npm run seed:upload -- --part 1/2
```

On computer 2:

```powershell
npm run seed -- --part 2/2
```

```powershell
npm run seed:upload -- --part 2/2
```

**Leftovers.** A host that one network blocks is never tried by the other computer for that half. After round 2, run a whole seed on the computer with the better network (or on a VPN, with `--recheck-hosts`). It reads only what is still missing:

```powershell
npm run seed
```

```powershell
npm run seed:upload
```

- Ctrl+C, sleep or a lost connection: run the same command again, with the same `--part`.
- If an upload refuses because of IPAs on hosts this network cannot reach, upload what you have; the leftovers step reads them:

  ```powershell
  npm run seed:upload -- --part 1/2 --force
  ```

  (`2/2` on computer 2.)
- `.cache/seed-report.md` and the progress line say which part ran; the report counts only that part.

### Continuing the seed on another computer

The results travel through the **Backend**. On the first computer run `node src/cli.js seed-upload --force`. On the other one follow the steps above: `seed` first merges what the **Backend** holds, then reads only what is left. `npm run seed:download` does the same merge by hand and stops.

The upload merges with what is already in the **Backend**, so nothing read on either computer is lost. `hosts.json` is never moved: hosts that one network blocks are tried again on the other.

### Setting up Cloudflare

The site is a static-assets Worker named `ipa-sources`, built by Cloudflare's Workers Builds from the `publish` branch. [`deploy/wrangler.jsonc`](deploy/wrangler.jsonc) is copied to that branch's root on every build and tells Cloudflare to upload only `site/`.

1. In the Cloudflare dashboard, go to *Workers & Pages* and create a Worker named `ipa-sources` connected to this GitHub repository. The name must match `name` in `deploy/wrangler.jsonc`, or the build fails.
2. In the Worker's *Settings → Build*: leave the build command empty and keep the deploy command `npx wrangler deploy`.
3. In *Settings → Build → Branch control*, set the production branch to `publish` and turn off preview builds, so pushes to `main` don't build.
4. In *Settings → Domains & Routes*, add the custom domain `ipa-sources.aadityajain.dev`. A new custom domain can show an error for a few minutes while Cloudflare issues its certificate.

Every push to `publish` deploys. Workers static assets allow 20,000 files and 25 MiB per file on the free plan; there are about 270 files, and the largest Source File is about 11 MB.

### Custom domain

`baseURL` in `config.json` is `https://ipa-sources.aadityajain.dev`. Changing it changes every Source URL, so anyone who already added a Source has to add it again. `identifierPrefix` (`io.github.aadityajain-dev.ipa-sources`) must never change, even though it still names GitHub: Stores link installed apps to it.

## License

[GPL-3.0](LICENSE)

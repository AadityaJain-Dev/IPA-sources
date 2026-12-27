# Keep the state in a private repository, and the code public

`_state` is the data the runs collect: the IPA facts, the **Variant** registry and more. When this was decided (2026-12-27) it sat on the public `publish` branch next to `site/`, so anyone who cloned this repository got all of it. It took hours to collect, and it grows with the [IPA re-read](../../.scratch/ipa-reread/spec.md). So we keep it in a private GitHub repository, called the **Backend**, on its `main` branch. The code stays public, so people can see what the site does and trust it. `publish` keeps only what the site serves: `site/` and `wrangler.jsonc`. The reasons are recorded in the [private-state spec](../../.scratch/private-state/spec.md).

The **Backend**'s `owner/name` is the repository secret `BACKEND_REPO` (a secret, so Actions masks the name in public logs). It is never written into code, config or docs. The daily run gets in with the secret `BACKEND_TOKEN`, a fine-grained token limited to the **Backend** with *Contents: Read and write*. The local seed commands use the maintainer's own git login and read `BACKEND_REPO` from the environment.

## What the Backend holds

Its root holds what `_state/` held, plus the stores added later:

- `ipa-facts/`: the facts store, in 16 files.
- `variants.json`: the **Variant** registry.
- `hosts.json` and `avatars/`: written by Actions. They describe the network Actions runs on, so a local seed never uploads or downloads them.
- `bridges.json`: **Source** slug → URL of a feed shared privately. The maintainer edits it by hand and the build only reads it. Its URLs are never logged or published.
- As each is built: the pass stores of the IPA re-read, `ipa-facts-archive.jsonl` (old facts records, kept instead of deleted) and `entries.jsonl` (the **Entry** archive).

## Order of writes

A run pushes the **Backend** first, and publishes `site/` only after that push succeeded. In the other order, a run could publish new **Variant IDs** that the registry never saved. The next run would choose different ones, which changes a published identity ([ADR-0002](0002-one-app-per-variant-with-derived-bundle-ids.md)).

## Considered Options

- **Leave `_state` on `publish`**: rejected, because it gives the collected data to anyone who clones the repository.
- **Make the code private too**: rejected, because trust matters more. The code is GPLv3 and running a copy as a website is not distribution, so a copycat site owes nothing back. We accept that.
- **Store the state in Cloudflare R2**: rejected, although it would be free at this size. In a private repository the git history is the backup (`variants.json` must never be lost), `seed:upload` and `seed:download` already use git, and sorted files keep the daily diffs small. R2 stays an option for large binaries such as icons.

## Consequences

- An expired `BACKEND_TOKEN` stops the daily run. The run must fail with a clear message.
- A build refuses to run when its state folder has no `variants.json` but the output already has a `site/index.json`. An empty or wrong **Backend** therefore can't re-choose every **Variant ID**.
- The old `_state` in `publish`'s history and in existing clones can't be recalled. Rewriting `publish` without it is a [separate decision](../../.scratch/private-state/issues/08-rewrite-publish-history.md).
- The IPA re-read runs only after the switch, so the richer data is never public.

# Contributing

This project splits a large sideloading catalog, the **Aggregate Repo**, into one **Source File** per **Source**, and checks what is inside every IPA. Every IPA comes from a third-party feed: **nothing is hosted here**. The words in bold are defined in the [glossary](GLOSSARY.md).

AI agent working for a contributor? Read [CONTRIBUTING-AGENTS.md](CONTRIBUTING-AGENTS.md).

## Ways to help

| You want to | Do this |
|---|---|
| Report a bug or suggest a feature | [Open an issue](https://github.com/AadityaJain-Dev/IPA-sources/issues/new/choose). Check [closed.md](.scratch/closed.md) first: it lists what was already built or rejected. |
| Add a **Source** that has a feed | [Adding a feed](#adding-a-feed) |
| Point out something that has no feed | [Wanted Lists](#wanted-lists) |
| Make a feed for something on a **Wanted List** | [Building a Bridge](#building-a-bridge) |
| Correct a **Source** (name, icon, missing builds, wrong **Source**) | Open a *Fix a Source* issue |
| Suggest a **Trust Level** | [Trust Levels](#trust-levels) |
| Remove your **Source**, or have it Verified | [Owners](#owners) |
| Fix or improve the code | [Code](#code) |

Contributions arrive as issues and pull requests on GitHub. `.scratch/` is the maintainer's own tracker: don't add to it.

## Adding a feed

**Feeds are not read yet:** a line added now is kept, but nothing appears on the site until the reader is built ([roadmap](.scratch/roadmap.md)).

A feed is an AltStore-format JSON file of apps. Publishing it, and keeping it working, is its owner's job. A GitHub project that publishes its own source JSON is an ordinary feed.

Add one line to [`feeds.json`](feeds.json), `"<slug>": "<feed URL>"`, keeping the lines sorted by slug. That line is the only way a contribution adds a **Source**. `sources.json` is the maintainer's list for the **Aggregate Repo**, so don't edit it.

**The slug** names your **Source** in its published URL, so it is never renamed once published:

- lowercase letters, digits and single dashes, 3 to 40 characters
- made from the feed's `name`, and not only words like `repo`, `ipa` or `source`
- `unclassified` and anything starting with `github-` are reserved
- if the **Source** is already published here, use its existing slug; otherwise one that no **Source** has
- the maintainer may change it in review

Check the feed first:

```sh
npm run source:check -- <feed URL> --slug <slug>
```

Leave out `--slug` to have one suggested. It reads the feed and what is published here, changes nothing, and prints a report: paste it into the pull request. It says where your **Entries** would land, and whether the feed has so many unread IPAs (over 1,000) that the maintainer has to read them first. GitHub runs the same check on the line you add. The full list is under [source:check](docs/design.md#sourcecheck).

`npm test` checks the line. The full rules are under [Feeds](docs/design.md#feeds) in the design record.

**The feed** is refused only for technical or malware reasons: a download that needs a login, a CAPTCHA or a link shortener; plain HTTP; a `robots.txt` that disallows us; a feed that does not parse; confirmed malware reports. Tweaked and decrypted apps are not refused for that alone. The maintainer may refuse anything else, and says why. The same feed is listed only once.

**Published Entries never move.** **Entries** your feed lists that already belong to a published **Source** stay there.

Your **Source**'s name, icon and website come from the feed itself, and it starts at the Standard **Trust Level**.

**When your feed breaks**, nothing is removed: your **Entries** stay as last read and the run report names the feed. After more than 14 days without a good read of any of its feeds, the site shows "Not updated since <date>" under the **Source**'s name, until a read succeeds again. The maintainer may then mark it Caution or remove it.

**A private feed** never goes in a pull request or an issue: both are public. Email its URL to the maintainer, at the address on their GitHub profile. The repository then holds only `"<slug>": "private"`.

## Wanted Lists

A GitHub repository, Telegram channel or website without a feed goes on a **Wanted List**. Nothing on the lists is read here: they tell people who build **Bridges** what is wanted.

| File | Add | Example |
|---|---|---|
| [`wanted/github.json`](wanted/github.json) | `owner/repo` | `c12n/ferry` |
| [`wanted/telegram.json`](wanted/telegram.json) | the channel handle: no `@`, no link | `melonipas` |
| [`wanted/websites.json`](wanted/websites.json) | the host and an optional path, with every `.` written `(dot)`, so it is never a working link | `www(dot)example(dot)com` |

Each list is sorted and has no duplicates; `npm test` checks the [format](docs/design.md#wanted-lists). A site that needs a login or a CAPTCHA, or whose `robots.txt` disallows everything, can't become a feed, so leave it off. No pull request? Open a *Wanted Source* issue.

## Building a Bridge

A **Bridge** is a feed you make, in your own repository, for an entry on a **Wanted List**. Scraping, hosting and keeping it working are yours; this repository does none of them ([why](docs/adr/0004-read-only-json.md)). When it works, submit it [like any feed](#adding-a-feed), publicly or privately. From then on it is an ordinary feed.

A build that links to a developer's own GitHub release goes to that **Developer Source**, or to the **Source** `sources.json` names for the repository, whichever feed lists it.

Design notes for three **Bridges** nobody has built yet: [GitHub releases](.scratch/github-collector/spec.md), [Telegram](.scratch/telegram-bridge/spec.md), [websites](.scratch/website-bridge/spec.md).

## Trust Levels

A **Trust Level** says how far the maintainer trusts a **Source**. It is set by hand and never worked out from data.

| Level | Meaning |
|---|---|
| Verified | The developer's own host |
| Trusted | Well regarded |
| Standard | No judgement either way; where every new **Source** starts |
| Unverified | Little reviewed |
| Caution | Known problems; always with a reason |

Only the maintainer sets one, in `trust.json`. To suggest one, give your evidence: in the pull request that adds the feed, or in a *Fix a Source* issue.

## Owners

If a **Source** is yours, you may ask for its removal, or for the Verified level, in an issue. The maintainer decides.

Prove that it is yours with a link back: a line in your repository's README, a file on your host or a post in your channel that names the issue. Proof matters only for removal and Verified.

This project hosts no IPAs, so **a takedown notice goes to the host that serves the file**.

## Code

You need Node.js 22 or newer.

```sh
npm ci      # install the packages
npm test    # run the fast tests; GitHub runs all of them on your pull request
```

[Running it](README.md#running-it) shows how to build the site locally; use the small trial there.

Read these first: the [glossary](GLOSSARY.md), and use its words; the [design record](docs/design.md), and update it in the same change as the behaviour; [closed.md](.scratch/closed.md); and the [rules that are easy to break](AGENTS.md#rules-that-are-easy-to-break), with what counts as a [breaking change](AGENTS.md#breaking-changes). In short:

- **Never change a published identity**: a slug, `identifierPrefix`, `baseURL` or a **Variant ID**. Installed apps stop getting updates.
- **No new npm package** without a strong case: Node's built-ins do most of it.
- **Be polite to download hosts.** Keep to the limits in `config.json`.
- **Keep the boundary:** this repository reads JSON. It hosts no IPA, scrapes no website, reads no GitHub releases and runs no Telegram client.
- Never commit `repo.json` or `.cache/`.

## Pull requests

Work on a fork and a branch. A pull request does one of three things: **adds a feed**, **adds to a Wanted List**, or **changes code** (documentation included). The template lists what to check. GitHub then runs the tests on it, and `source:check` on an added or changed feed line. The maintainer reviews it, may change a slug, and merges.

## License

Contributions fall under the repository's [GPL-3.0](LICENSE). There is no agreement to sign.

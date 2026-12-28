# IPA Sources

Splits one large aggregated sideloading catalog into one catalog per **Source**, so each can be trusted, added or left out on its own in a **Store**.

## Language

**Aggregate Repo**:
Alan's Gigantic Repo (`https://fastsign.dev/repo.json`): one catalog that combines the **Entries** of many **Sources**.
_Avoid_: gigantic repo, fastsign repo, the JSON

**Backend**:
The private repository that holds the run's state (`_state`). Its name is the repository secret `BACKEND_REPO` (a secret, so Actions masks the name in public logs).
_Avoid_: data repository, state repository, server

**Bridge**:
A feed someone builds, in another repository, for an entry on a **Wanted List**. Once submitted it is an ordinary feed.
_Avoid_: scraper, adapter

**Collector**:
Code that reads one kind of **Upstream** and returns **Entries** in the **Aggregate Repo**'s shape. There are two: the **Aggregate Repo** and feeds.
_Avoid_: reader, fetcher, scraper

**Upstream**:
A place **Entries** come from: the **Aggregate Repo** or an AltStore-format feed listed in `feeds.json`.
_Avoid_: source (that is who published the **Entry**)

**Wanted List**:
A list in `wanted/` of GitHub repositories, Telegram channels or websites that have no feed yet. Anyone may add to it; this repository never fetches from it.
_Avoid_: request list, requested Sources

**Source**:
Who published an **Entry**: an app repository, a Telegram channel or a website, whether its **Entries** reach us through the **Aggregate Repo** or an **Upstream**.
_Avoid_: repo (ambiguous with **Aggregate Repo**), developer, maintainer

**Developer**:
The person or team named in an **Entry**'s `developerName`; sometimes the **Source**'s name, sometimes a list of names, and never a reliable way to identify the **Source**.
_Avoid_: source, author

**Entry**:
One version of one app, as an **Upstream** lists it; in the **Aggregate Repo**, one item of its app list. Visitors to the public page see **Entries** counted as "versions".
_Avoid_: app (one app can have many **Entries**), IPA

**Unverified**:
Said of an **Entry** whose IPA, or the details file inside it, has not been read, so its facts are only what the **Source** says.
_Avoid_: not checked, unsafe

**Trust Level**:
The rating of a **Source**, best first: Verified, Trusted, Standard, Unverified or Caution, with an optional reason (Caution must give one). The maintainer gives it by hand. A **Developer Source** the maintainer has not rated is Verified, because it is the **Developer**'s own releases; any other unrated **Source** is Standard. Never worked out from what a **Source** publishes. The Unverified level is about the **Source**'s reputation; an **Unverified** **Entry** is about its IPA not being read.
_Avoid_: popularity, safety score

**App**:
All **Entries** in one **Source** that share a bundle identifier; a **Store** treats them as a single app with a list of versions.
_Avoid_: listing, item

**Variant**:
An **Entry** whose name differs from the other **Entries** of the same **App**: a different tweak of the same original app, not a newer release of it.
_Avoid_: duplicate, fork

**Fingerprint**:
What an **Entry**'s IPA actually contains that identifies its tweak: the injected tweak libraries and whether it has app extensions. **Entries** of one **App** with the same **Fingerprint** belong to the same **Variant**.
_Avoid_: hash, signature

**Settings Bundle**:
A tweak's own `*.bundle` folder in the app, holding its settings screen (`Root.plist`) or its English strings, which give the feature list. Apple's `Settings.bundle` is not one.
_Avoid_: preference bundle, settings folder

**Variant ID**:
The bundle identifier a **Source File** gives a **Variant**: the real one for one **Variant** per **App**, a derived one for the others. Once given, it never changes.
_Avoid_: fake bundle ID, alias

**Shared Bundle ID**:
A bundle identifier that more than one **Source File** publishes, often for different tweaks of the same original app. A **Store** that merges apps across **Sources** (BariStore) shows them as one app.
_Avoid_: bundle ID collision, duplicate ID

**Facts Summary**:
The verified facts about a build (tweaks, bundle ID, minimum iOS, devices, App IDs) and its warnings, placed at the top of its description in a **Source File**.
_Avoid_: header, metadata block

**Facts key**:
The download URL with its volatile part removed (the daily token in `fastsign.dev/d/<token>/…` becomes `*`). The facts store finds an IPA's record by it, so the same file under a new token is not read again.
_Avoid_: URL key, cache key

**Facts version**:
Which set of facts an IPA's record holds. It goes up when a read starts collecting more; a record below the current version stays in use until the local seed run reads that IPA again.
_Avoid_: schema version, format version

**Tweak File**:
A file inside an IPA that can belong to its tweak: a `.dylib` anywhere in the app (Swift's own libraries not counted), or the `Root.plist` or an English `.strings` file of a tweak's own bundle. A bundle is a tweak's own when it holds a `Root.plist` or is named after one of those `.dylib` files; Apple's `Settings.bundle` and a framework's bundles never are. The CRC32 and size that the zip lists for a **Tweak File** identify it without downloading it.
_Avoid_: mod file, payload

**Build Marker**:
A label saying how an **Entry**'s build differs from others of the same tweak (for example "No Plugins", "Not Patched", "iOS 15+", "TrollStore only"); it may appear in the name, the file name, the subtitle or the description.
_Avoid_: tag, flavor

**Download Origin**:
Where an **Entry**'s download link points (a Telegram channel handle, a repository, or a host); the first evidence used to decide which **Source** an **Entry** came from.
_Avoid_: URL, host

**Developer Source**:
A **Source** made for one **Developer** from the **Entries** that link to that **Developer**'s own GitHub releases, and named after them.
_Avoid_: GitHub source, author source

**Unclassified**:
The bucket for **Entries** that no **Source** claims: the **Download Origin** matches no known **Source** and is not a **Developer**'s own GitHub releases, and no feed listed the **Entry** when it was first kept.
_Avoid_: misc, other, unknown source

**Source File**:
The published catalog holding the **Entries** of one **Source**, which a **Store** can add on its own.
_Avoid_: split file, output JSON

**Source Icon**:
The picture shown for a **Source** and its **Source File**; it must be the picture the **Source** itself shows, so people can tell it is the same **Source**.
_Avoid_: logo, avatar (an avatar is one place the picture can come from)

**Store**:
The sideloading app on the iPhone that reads **Source Files** (BariStore).
_Avoid_: signer, client

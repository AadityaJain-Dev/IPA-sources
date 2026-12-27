An app listed by several sources shows the first source's description, icon and screenshots on every source's version

**Issue type:** Bug report

**Description**

When two sources list apps with the same `bundleIdentifier`, BariStore shows them as one app with one version per source, which is a nice way to pick where to download from. But the app's description, icon, screenshots, developer and subtitle always come from the first source in my list, while the page opens on the newest version from any source. Many sources list different tweaks of one app under its original bundle ID, so the page often describes one tweak while offering another.

Steps to reproduce:

1. Add `https://ipa-sources.aadityajain.dev/sources/fouad-raheb.json`, then `https://ipa-sources.aadityajain.dev/sources/ipavault.json`. Both list an Instagram build as `com.burbn.instagram`: Regram 458.0.0 and RyukGram 460.0.0.
2. Open Instagram.

Expected: the page opens on RyukGram 460.0.0 and shows RyukGram's description, icon and screenshots. Picking Regram's version shows Regram's.

Actual: the title says RyukGram, but the description, icon and screenshots are Regram's, from the first source.

From the code (1.7.2): `store._build()` keeps the first source's app fields for the merged card, filling `icon`, `screenshots` and `category` from a later source only when they are missing. `defaultVersion()` picks the newest stable version from any source. `VIEWS.app` uses the version's own `app_name` and `notes`, but the card's `description`, icon and screenshots. Updates are fine: `offer()` already matches the installed copy's source and channel.

Proposal: keep each source's app fields (name, developer, subtitle, description, icon, tint, screenshots, category) with its version. The page and the card show the fields of the version on screen, falling back to the card's when that source gave none. An installed app opens on its own source's version. Apps listed by one source don't change.

For comparison, AltStore, SideStore, Feather and Ksign list the two as separate apps, each with its own source's fields.

**Diagnostics**

BariStore 1.7.2. Our sources publish 373 bundle IDs that appear in more than one source (909 apps), so this affects many cards when several of them are added.

- [x] I wrote the title and description in English.

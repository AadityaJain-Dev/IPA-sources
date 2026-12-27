# 02: feeds.json and the slug rules

Status: ready-for-agent
Blocked by: nothing

Spec: [../spec.md](../spec.md), *feeds.json*

Test-first. A module, `src/feeds.js`, plus `feeds.json` (`{}` to start) at the root.

- `loadFeeds(path, { sources })` reads the raw text and refuses, with a message naming the slug:
  - anything but an object
  - keys out of slug order
  - a slug listed twice (found in the raw text)
  - a value that is neither an HTTPS URL nor `"private"`
  - the same URL twice (compared after `new URL()`), or the **Aggregate Repo**'s URL
  - a slug that breaks `checkSlug`
- It returns `[{ slug, url | private: true, known }]` in slug order. `known` is true when `sources.json` has the slug.
- `checkSlug(slug)` checks the slug rules a file can show: format, 3–40 characters, not only generic words, not reserved.
- `suggestSlug(name)` turns a feed's `name` into a slug that passes `checkSlug`, or returns null. Accents are folded, apostrophes are dropped, other characters become dashes, and the result is cut at a dash to 40 characters.
- `duplicateIdentifiers(results)` returns the feeds whose AltStore `identifier` repeats an earlier one in slug order. feed-collector/02 calls it after reading.
- A test loads the real `feeds.json`.
- Nothing reads the feeds yet.
- `docs/design.md`: a new *Feeds* section (the file, its values, the slug rules, which rules `source:check` checks). Add `feeds.json` to README's *Repository layout*.

**Acceptance**

- Each refusal above has a failing-input test whose message names the slug: a duplicate key, unsorted keys, an `http://` URL, a duplicate URL, `repo-ipa`, `ab`, a 41-character slug, `unclassified`, `github-foo`, `Bad_Slug`.
- `suggestSlug` tests:
  - "Blatant's IPA Library" gives `blatants-ipa-library`
  - a name of only generic words gives null
  - a 60-character name is cut at a dash
- `duplicateIdentifiers` flags the later of two equal identifiers.
- The real `feeds.json` passes.

## Comments

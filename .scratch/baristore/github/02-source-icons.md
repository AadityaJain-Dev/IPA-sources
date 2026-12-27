Show each source's own icon in the Sources tab

**Issue type:** Feature request

**Description**

In Options › Sources, only BariStore's own source shows a real picture. Every other source shows the same "layers" glyph, so a long list of imported sources is hard to scan.

Most AltSources publish an icon: AltStore's source-level `iconURL`, and ESign-style sources use `META.repoIcon`. BariStore doesn't read either today. `parse_source()` reads only the name, identifier, apps and news, and `srcIcon()` in `page/sources.js` draws the glyph for every source that isn't BariStore's own.

Proposal:

- read the source's `iconURL`, else `META.repoIcon` (`https` only), and keep it with the source the way `name` and `identifier` are kept
- in the Sources tab, show it through the existing `/icon` route and lazy loading that app icons already use, in the same 30 px tile
- keep today's glyph tile when there is no icon or the picture fails, with no error toast
- show the picture greyed out for a source that is turned off, and with a small orange warning marker for a source in error
- BariStore's own source keeps its logo

Steps to see it: add `https://ipa-sources.aadityajain.dev/sources/apptesters-ipa-repo.json` (its `iconURL` is a PNG) and open Options › Sources. Expected: its icon. Actual: the generic glyph.

**Diagnostics**

BariStore 1.7.2.

- [x] I wrote the title and description in English.

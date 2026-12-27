# Spec: fixes to BariStore

Status: ready-for-agent

Decided 2026-12-28: what our **Source Files** can't fix in BariStore is fixed in BariStore itself. The maintainer files each issue on [barismd/BariStore](https://github.com/barismd/BariStore). An agent then makes the change in the maintainer's fork, checked out next to this repository as `../BariStore`. This replaces the earlier "no change to BariStore" decision of 2026-12-22.

Terms (**Source**, **Source File**, **Store**, **Variant**, **Variant ID**, **Shared Bundle ID**) are as in [GLOSSARY.md](../../GLOSSARY.md). BariStore code facts were read from BariStore 1.7.2 (`f5ee573`, 2026-12-28). Check them again in the clone, because the code moves fast.

## The issues

Each ticket has a spec for the agent. The matching text for GitHub is in `github/`, with the title on the first line and then the template's fields.

| # | Ticket | GitHub text | What's wrong |
| --- | --- | --- | --- |
| 01 | [issues/01-merged-app-fields.md](issues/01-merged-app-fields.md) | [github/01-merged-app-fields.md](github/01-merged-app-fields.md) | An app that several sources list under one bundle ID shows the first source's name, description, icon and screenshots, even on another source's version |
| 02 | [issues/02-source-icons.md](issues/02-source-icons.md) | [github/02-source-icons.md](github/02-source-icons.md) | The Sources tab shows a generic glyph for every source except BariStore's own |
| 03 | [issues/03-version-history.md](issues/03-version-history.md) | [github/03-version-history.md](github/03-version-history.md) | Only the first entry of `versions[]` is read, so older builds can't be installed |

The three are independent. 01 and 03 both touch `_build()` in `store.py` and the version picker in `page/store.js`, so build them one after the other.

## How other Stores do it (for 01)

Read from each project's code on 2026-12-28 and not run on a device. Details are in [docs/store-compatibility.md](../../docs/store-compatibility.md).

| Store | Same bundle ID in two sources | Whose fields | Updates come from |
| --- | --- | --- | --- |
| AltStore | Two separate apps (unique per source + bundle ID) | Each its own | The source it was installed from |
| SideStore | Two separate apps (unique per source + bundle ID) | Each its own | The source it was installed from |
| Feather | Two separate apps (a flat list of every source's apps) | Each its own | The source it was downloaded from |
| Ksign | Two separate apps | Each its own | No update check found |
| FlareStore | Unknown (closed source) | Unknown | Unknown |
| **BariStore** | **One app, one version per source** | **The first source's** | The source it was installed from |

BariStore's one card per app is a good idea: when several sources offer the same app, you pick where to get it. 01 keeps that card and only makes every field follow the source of the version on screen.

## Rules for the agent working in BariStore

From BariStore's `AGENTS.md`. Read it again in the clone, because it may have changed:

- Every test passes on Linux: `for t in tests/test_*.py; do python3 -I "$t"; done`. Add tests under `tests/test_*.py`. `tests/test_store.py` already covers the catalog.
- Check the page in Chromium after changing it: every page touched, light and dark, 390 px and 1180 px, and Arabic.
- Bump `VERSION` in `baristore/__init__.py` on every functional change.
- No dead code, no extra files. Code, comments and commits are in English.
- Commits are the owner's alone, with no agent as co-author and no chat or session links.
- GitHub issues and pull requests are the owner's. Open the PR only when asked, and ask which branch it targets: `test` takes the alphas, and a release on `main` is its own commit.

## Comments

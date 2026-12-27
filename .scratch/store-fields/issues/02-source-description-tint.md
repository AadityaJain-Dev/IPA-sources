# 02: A Source's description and tint

Status: ready-for-agent
Blocked by: 01 (it uses `tintOf`)

Spec: [../spec.md](../spec.md), *Decisions*

Test-first.

- `src/source-file.js` writes a top-level `description` for each **Source File**, built from what the build knows: the **Source**'s name and kind, its number of published apps, that each build is checked from its IPA, and where the data comes from (see the spec's example). No new field in `sources.json`.
- A top-level `tintColor`: `tintOf` of the Source Icon when it is a PNG; the tile's own colour when the icon is a generated tile (`src/icons.js`); none for a JPEG.
- The validation of a **Source File** checks both: `description` a non-empty string, `tintColor` six hex digits when present.
- `docs/design.md` *Source File format*: the two fields. Check `docs/store-compatibility.md` for how each Store reads a source's `description` and `tintColor`; add a line where it says nothing.

**Acceptance**

- Tests: the description for a Telegram **Source** and a **Developer Source**, with the app count; a PNG icon, a tile and a JPEG icon each give the right tint or none.
- A trial build writes both fields in every **Source File**, except `tintColor` for JPEG icons.

Breaking for users: none. Both fields are new.

## Comments

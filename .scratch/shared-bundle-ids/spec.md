# Spec: Shared Bundle IDs on our side

Status: ready-for-agent

A **Shared Bundle ID** is a bundle ID that more than one **Source File** publishes, often for different tweaks of the same original app ([GLOSSARY.md](../../GLOSSARY.md)). On 2026-12-28 there were 373 of them, covering 909 apps. `com.burbn.instagram` was in 15 Source Files: RyukGram, Regram, Beegram, Theta and more.

What a **Store** shows for them is fixed in the Store, not in our IDs: changing an ID would cut installed copies off from updates and make the app uninstallable in AltStore. See [docs/store-compatibility.md](../../docs/store-compatibility.md); the BariStore fix is an issue on BariStore itself. Two things are ours to fix, decided 2026-12-28 while grilling the BariStore report.

## Decisions

1. **The stored app icons are keyed by bundle ID plus Fingerprint, and each file is named by the picture's CRC32 and size.**
   - Today the app icons pass keeps one icon per real bundle ID across every **Source**, so all Instagram tweaks share one file, and whichever build was read last wins.
   - With the **Fingerprint** in the key (the tweak libraries, and whether the app has extensions), each tweak gets its own icon, and the same tweak in several **Sources** shares one.
   - Naming each file by the CRC32 and size that the zip lists for the chosen picture (the identity a **Tweak File** already uses) means one picture is stored once, and two different pictures never write over each other.
   - It needs no new facts and no re-read of the IPAs. Rejected: keying by the icon's CRC32 alone, which would need a new **Facts version** and another full read of every IPA. Known gap: two builds of one tweak with different icons share the newest build's icon.
   - Nothing published uses the stored icons yet (every app has its **Source**'s own icon), so no app changes today.
2. **The run report counts Shared Bundle IDs**, and how many of them carry more than one **Fingerprint**. That makes the problem measurable, so a Store fix can be checked against it. The count is report-only and changes nothing in the **Source Files**.

## Tickets

| # | Ticket | Blocked by | Status |
| --- | --- | --- | --- |
| 01 | [Key app icons by Fingerprint, and count Shared Bundle IDs](issues/01-icon-key-and-count.md) | none | ready-for-agent |

## Comments

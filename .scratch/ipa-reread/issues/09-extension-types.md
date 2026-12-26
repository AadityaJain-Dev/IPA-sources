# 09: Extension types

Status: ready-for-agent
Blocked by: 04

Spec: [../spec.md](../spec.md), *Separate passes*

Test-first. A store, `_state/extension-types.json`: (real bundle ID, extension folder name) → extension point.

- For each pair with no entry, read that extension's `Info.plist` once, from the newest verified build holding it, and keep `NSExtension.NSExtensionPointIdentifier`.
- A label map in code: `com.apple.widgetkit-extension` → Widget, `com.apple.share-services` → Share, `com.apple.usernotifications.service` → Notification service, `…content-extension` → Notification content, `com.apple.keyboard-service` → Keyboard, `com.apple.Safari.web-extension` → Safari extension, `com.apple.intents-service` → Siri, `com.apple.broadcast-services-*` → Screen broadcast, and so on. Unknown points become "Other".
- Its own budget. Runs in the seed and, for new pairs, on Actions.

**Acceptance**

- Tests cover: the label map, unknown points, a missing or broken plist (no entry, retried later), budget.

## Comments

# 08: Extension point labels

Status: ready-for-agent
Blocked by: nothing

Spec: [../spec.md](../spec.md), *Separate passes*, extension types

A pure module, `src/extension-points.js`, test-first. Step 15 wires it in, and step 18 uses `describeExtensions`.

- `extensionLabel(pointIdentifier)`. For example:
  - `com.apple.widgetkit-extension` → Widget
  - `com.apple.share-services` → Share
  - `com.apple.usernotifications.service` → Notification service
  - `com.apple.usernotifications.content-extension` → Notification content
  - `com.apple.keyboard-service` → Keyboard
  - `com.apple.Safari.web-extension` → Safari extension
  - `com.apple.intents-service` / `com.apple.intents-ui-service` → Siri
  - `com.apple.broadcast-services-*` → Screen broadcast
  - and the other common points

  Unknown points become "Other".
- `describeExtensions(labels)`: "2 widgets, Share, Notifications". Counts merge, and singular and plural are handled.
- `docs/design.md` *Code and tests* lists the module.

**Acceptance**

- Tests for every mapped point, an unknown one, and the description's counting and order.

## Comments

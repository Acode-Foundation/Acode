# Preinstalled plugins

The release build reads `ACODE_PREINSTALL_CONFIG` as the path to an approved JSON release lock. Leave this unset until both plugins support deferred startup and the marketplace can accept receipts. F-Droid ignores the lock. No plugin binaries belong in this repository.

The lock is an object keyed by `acode.ai.agent` and `io.foxbiz.acode_academy`. Both entries are required.

| Field | Value |
| --- | --- |
| `version` | Published three-part version from the approved ZIP |
| `publisher` | Trusted numeric marketplace user ID as a string, matching the server configuration |
| `url` | Immutable HTTPS release artifact URL for those exact bytes |
| `sha256` | Lowercase SHA-256 of the complete ZIP, verified against its published scan |

## Release order

1. Provision receipt storage and release the marketplace changes before publishing the plugins. This ensures the minimum Acode build is saved with each release. Configure the trusted publisher IDs and verify duplicate receipts in an isolated environment.
2. Publish and approve both plugin builds with new versions. Check the minimum build, publisher and SHA-256 in `/api/plugin/preinstall/manifest` against the approved ZIPs. Confirm both handle `preinstalled: true` and request `deferUntilVisible` when adding their sidebar entries.
3. Pin the reviewed artifacts and supply the lock to each Android store and iOS build. Use a full web build when switching variants. Rspack verifies the ZIPs from `node_modules/.cache/preinstalled-plugins/<sha256>.zip` or downloads missing ones. A missing pin, failed download, checksum mismatch or invalid package fails a configured build.
4. Test a clean first launch offline, reconnect, restart and uninstall. Existing installations must retain their current plugins. Confirm the F-Droid package contains no `preinstalled/` assets.

Before enabling iOS, review [App Review Guidelines 2.5.2 and 4.7](https://developer.apple.com/app-store/review/guidelines/#mini-apps-mini-games-streaming-games-chatbots-plug-ins-and-game-emulators). Confirm Apple's permission for native API exposure, consent for each instance of data or permission sharing, the plugin index and universal links, age restrictions, moderation and payment handling. Keep the iOS lock unset until these requirements are met. Keep the proprietary Academy package out of [F-Droid builds](https://f-droid.org/en/docs/Inclusion_Policy/).

The editor appears before setup. Acode issues a single anonymous manifest request and downloads only newer compatible packages. Bundled copies installed without a successful check get a single catch-up, staged until the next launch. Manual installation, restore and removal take precedence. Activation queues a random per-plugin receipt, independent of the plugin directory and settings backup. A clean installation creates new receipts. Ranking and developer payouts use only ordinary marketplace downloads.

The editor can continue after 15 seconds while activation retains the plugin lock. After 60 seconds Acode signals cancellation. If initialization has started, Acode waits for it to finish and unmounts the plugin before loading a replacement. If a downloaded initializer never returns, the next launch uses the bundle. Disabling during startup saves the preference immediately and queues cleanup under the same lock.

Updates keep the old directory until initialization succeeds. Interrupted replacements recover before theme loading. An approved catalog that omits a plugin finishes catch-up and restores ordinary update checks. Gradle rejects reused store assets on F-Droid, including builds with `--skip-web`.

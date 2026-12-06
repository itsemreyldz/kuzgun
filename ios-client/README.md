# KUZGUN — iOS client

Swift · SwiftUI · WKWebView · `core-vault` (Rust) via UniFFI.
Bundle id: `com.kuzgun.browser` · iOS 17+ · iPhone and iPad.

> **Status: skeleton, not yet compiled.** The Rust side (`core-vault`, the UniFFI surface, generated
> Swift bindings) is built and tested in the monorepo, and the Swift bindings were generated successfully
> from it. The Swift code in this folder was written on a Windows machine without Xcode, so expect to fix a
> handful of compiler complaints on the first build. The pure-logic package (`KuzgunLogic`) is plain
> Foundation and its tests run with `swift test`.

## Build

```bash
# 1. once (macOS + Xcode)
rustup target add aarch64-apple-ios aarch64-apple-ios-sim x86_64-apple-ios
brew install xcodegen

# 2. Rust core → CoreVaultFFI.xcframework (static) + Generated/core_vault.swift
ios-client/scripts/build-core.sh

# 3. Xcode project, tests, run
cd ios-client
xcodegen generate            # creates KUZGUN.xcodeproj and App/Info.plist from project.yml
swift test                   # pure-Swift tests: Input, Radial, VaultModels, Telemetry
open KUZGUN.xcodeproj        # pick a team under Signing & Capabilities, then Run
```

`Generated/`, `CoreVaultFFI.xcframework/` and the Xcode project are git-ignored; the bindings are produced in
UniFFI *library mode* from the compiled library, so they cannot drift from the Rust API.

## How the pieces fit

| Piece | Where | Notes |
|---|---|---|
| Vault, crypto, shield, updater | `core-vault` → `KuzgunCore` | One instance in `AppModel`. Errors arrive as `KuzgunError.Failed(code:message:)` with the same stable codes as desktop and Android. |
| Engine | `App/WebEngine.swift` | One `WKWebView` per tab. Camera/mic/motion always denied, pop-ups folded into the same tab, no inspector, link previews off. |
| Shield gating | `decidePolicyFor` | Every navigation (main frame and sub-frames) is asked of `core.shieldCheck(...)`; only http(s) is allowed. |
| Fingerprint guard | `WKUserScript` at document start, all frames | Script text comes from `core.fingerprintGuardScript()`; probes are posted back through a message handler into X-Ray. |
| Cookies | `WKContentRuleList` | `block-cookies` for third-party loads, toggled by the vault setting. |
| Private tabs | `WKWebsiteDataStore.nonPersistent()` | Nothing touches the disk. |
| Radial ring | long-press on the page (0.6 s) or toolbar | Same four commands as desktop. |
| Ghost Mode | toolbar, ring, `Ctrl+Shift+X` (hardware keyboard) | 0.2 s crossfade to the news/weather decoy; closes private tabs, wipes WebKit data, cookies and cache, `core.ghostBurn`. Long-press the decoy masthead to leave. |
| Filter updates | `App/BackgroundRefresh.swift` | `BGAppRefreshTask` (about every 6 h, iOS decides) plus a refresh when the app becomes active; signed manifest only; honours the `auto_update.off` marker while the vault is locked. |
| Privacy hardening | `AppModel`, `RootView` | Vault excluded from backups, app-switcher snapshot blanked, no cleartext (ATS default), no permission prompts. |

## Known limits (honest list)

* **No sub-resource blocking from the core's rules.** WebKit only blocks sub-resources through
  `WKContentRuleList` JSON, which the core does not emit yet. On iOS the shield therefore gates *navigations*,
  injects the fingerprint guard, blocks third-party cookies and summarises pages; X-Ray shows navigation blocks
  and fingerprint probes, not individual blocked images/scripts.
* **Links from other apps:** iOS only lets an app receive `http(s)` links if Apple grants the
  `com.apple.developer.web-browser` entitlement. Until then the app accepts `kuzgun://open?url=https%3A%2F%2F…`.
* **App icon:** `App/Assets.xcassets/AppIcon.appiconset` is declared but empty. Export `assets/kuzgun-icon.svg`
  to a 1024×1024 PNG and drop it in.
* **Export compliance:** the app ships its own cryptography (Argon2id, XChaCha20-Poly1305, Ed25519);
  answer App Store Connect's encryption questionnaire accordingly (`ITSAppUsesNonExemptEncryption` is not preset).
* `panic = "abort"` in the Rust release profile: a panic ends the process instead of unwinding across FFI.

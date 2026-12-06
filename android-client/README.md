# KUZGUN — Android client

Kotlin · Jetpack Compose · GeckoView · `core-vault` (Rust) via UniFFI.
Package/applicationId: `com.kuzgun.browser`. minSdk 26, target/compile 36.

> **Status: skeleton, not yet compiled by CI.** The Rust side (`core-vault`, the UniFFI surface and
> the generated Kotlin bindings) is built and tested in the monorepo. This Android project was written
> without an Android SDK on the authoring machine, so expect to fix a few GeckoView/Compose API
> signature mismatches on first build (most likely in `engine/BrowserEngine.kt`).

## Build

```bash
# 1. once
rustup target add aarch64-linux-android armv7-linux-androideabi x86_64-linux-android
cargo install cargo-ndk
export ANDROID_NDK_HOME=/path/to/ndk          # + CMake from the SDK Manager (rustls → aws-lc)

# 2. Rust core → app/src/main/jniLibs/<abi>/libcore_vault.so  +  Kotlin bindings → app/src/main/java/uniffi
android-client/scripts/build-core.sh          # Windows: .\android-client\scripts\build-core.ps1

# 3. Gradle (the wrapper jar is not checked in)
cd android-client
gradle wrapper --gradle-version 8.14.8
./gradlew testDebugUnitTest                   # pure-JVM tests: Input, Radial, VaultJson
./gradlew installDebug
```

The Kotlin bindings are generated in UniFFI *library mode* from the compiled `.so`, so they can never
drift from the Rust API. Both `jniLibs/` and `uniffi/` are git-ignored.

## How the pieces fit

| Piece | Where | Notes |
|---|---|---|
| Vault, crypto, shield, updater | `core-vault` → `uniffi.core_vault.KuzgunCore` | One instance in `KuzgunApp`. Errors arrive as `KuzgunException.Failed(code, message)` with the same stable codes as desktop. |
| Engine | `engine/BrowserEngine.kt` | GeckoView, strict ETP, Safe Browsing off, permissions denied, private tabs = Gecko private mode. |
| Shield gating | `onLoadRequest` | Every top-level navigation is asked of `core.shieldCheck(...)` first; non-http(s) schemes are denied. |
| X-Ray | `onContentBlocked` → `core.shieldReportBlock` | Gecko's own tracker blocks are mirrored into the shield event log the X-Ray sheet polls. |
| Radial ring | `ContentDelegate.onContextMenu` | Long-press opens the ring at the touch point (also reachable from the toolbar). |
| Ghost Mode | `Ctrl+Shift+X` (hardware keyboard), toolbar, ring | 0.2 s crossfade into the news/weather decoy; closes private sessions, clears Gecko storage, `core.ghostBurn`. Long-press the decoy masthead to leave. |
| Filter updates | `engine/FilterRefreshWorker.kt` | WorkManager, every 6 h, signed manifest only; honours the `auto_update.off` marker so it works while the vault is locked. |
| Privacy hardening | manifest + `MainActivity` | `FLAG_SECURE`, `allowBackup=false`, no cleartext, only INTERNET/ACCESS_NETWORK_STATE. |

## Known limits (honest list)

* GeckoView cannot run the core's sub-resource rules or inject the fingerprint-guard script without a
  WebExtension; on Android, sub-resource blocking is Gecko's Enhanced Tracking Protection (strict).
  The core still gates navigations, summarises pages and receives ETP events for X-Ray.
* Updater trust root: filter lists are Ed25519-verified inside the core; the APK itself is updated
  through your distribution channel (no in-app APK updater, by design).
* `panic = "abort"` in the release profile: a Rust panic terminates the app instead of unwinding across FFI.

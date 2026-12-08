# KUZGUN — Android client

Kotlin · Jetpack Compose · GeckoView · `core-vault` (Rust) through UniFFI.
Package `com.kuzgun.browser`, minSdk 26, targetSdk 36, compileSdk 37.2.

> **Status: builds and passes its unit tests and lint; it has never run on a phone or emulator.**
> Gestures, biometrics, camera, voice, background playback, picture-in-picture, the data-saver
> extension and the in-app update need a real device.

## Build

Needs JDK 17, the Android SDK with NDK and CMake, Rust with the three Android targets, and
`cargo install cargo-ndk`. `node scripts/doctor.mjs` says what is missing.

```bash
node scripts/build-apk.mjs      # from the repository root; APKs land in dist/android/
```

The script builds the Rust core for arm64-v8a, armeabi-v7a and x86_64, generates the Kotlin bindings,
runs the unit tests, builds the release APKs and signs them.

### Signing key

Without a key the APKs are signed with a one-time key and named `…_temporary-key.apk`: fine for trying
out, useless for updates (Android refuses an update signed by another key). For releases make a key
once, keep it and its password safe and **never commit it**:

```bash
keytool -genkeypair -v -keystore kuzgun-android.keystore -alias kuzgun -keyalg RSA -keysize 4096 -validity 10000
```

Then set `KUZGUN_KEYSTORE` (path), `KUZGUN_KEYSTORE_PASSWORD` and, if not `kuzgun`, `KUZGUN_KEY_ALIAS`.
For GitHub Actions see the top of `.github/workflows/release.yml`.

### While developing

```bash
cd android-client
./gradlew testDebugUnitTest lintDebug
```

After changing the FFI, regenerate the bindings (the build script does this):

```bash
cargo build -p core-vault --features uniffi
cargo run -p core-vault --features bindgen --bin uniffi-bindgen -- generate \
  --library target/debug/core_vault.dll --language kotlin --no-format --out-dir android-client/app/src/main/java
```

Host debug library on purpose: the release profile strips the metadata the generator reads.
`jniLibs/` and `uniffi/` are git-ignored.

## How the pieces fit

| Piece | Where | Notes |
|---|---|---|
| Vault, crypto, shield, filter updates | `core-vault` → `uniffi.core_vault.KuzgunCore` | One instance in `KuzgunApp`. Errors are `KuzgunException.Failed(code, detail)` with the desktop's stable codes. |
| Engine | `engine/BrowserEngine.kt` | GeckoView, strict tracking protection, page permissions denied, private tabs in Gecko private mode, data saver as a built-in extension. |
| Controls | `ui/Capsule.kt`, `ui/TabDeck.kt` | Bottom capsule (top at 768 dp and wider): swipe for tabs, swipe up for the deck, hold for voice. |
| Biometrics | `device/QuickUnlock.kt` | Strong biometrics only, Keystore key invalidated by new enrolment. |
| Device features | `device/`, `DeviceActions.kt` | Voice (on-device only), shake, camera app for QR and documents, media service, APK update. |
| Languages | `model/Lang.kt`, `assets/lang.json` | Turkish is the source text; `LangTest` fails on a missing translation. |

## Known limits

* Sub-resource blocking on Android is Gecko's tracking protection; the core's own rules gate navigations
  and the pop-up targets, and receive Gecko's blocks for X-Ray.
* `FLAG_SECURE` is always on.
* No password manager, sync, local models or PDF markup on the phone.
* A Rust panic ends the app (`panic = "abort"`).

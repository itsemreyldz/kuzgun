#!/usr/bin/env bash
# Builds core-vault for Android (arm64-v8a, armeabi-v7a, x86_64) and generates the Kotlin bindings.
#
# Needs: Rust + `cargo install cargo-ndk`, `rustup target add aarch64-linux-android armv7-linux-androideabi x86_64-linux-android`,
#        Android NDK (ANDROID_NDK_HOME) and CMake (SDK Manager → "CMake"), because rustls uses aws-lc.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
APP="$ROOT/android-client/app"
JNI="$APP/src/main/jniLibs"
KOTLIN="$APP/src/main/java"

command -v cargo-ndk >/dev/null || { echo "cargo-ndk missing: cargo install cargo-ndk" >&2; exit 1; }
: "${ANDROID_NDK_HOME:?set ANDROID_NDK_HOME to your NDK directory}"

cd "$ROOT"
cargo ndk -t arm64-v8a -t armeabi-v7a -t x86_64 -o "$JNI" \
  build -p core-vault --release --features uniffi

# Library mode: the bindings are read from the compiled library itself, so they can never drift from the Rust API.
LIB="$JNI/arm64-v8a/libcore_vault.so"
[ -f "$LIB" ] || { echo "missing $LIB" >&2; exit 1; }
rm -rf "$KOTLIN/uniffi"
cargo run -q -p core-vault --features bindgen --bin uniffi-bindgen -- \
  generate --library "$LIB" --language kotlin --no-format --out-dir "$KOTLIN"

echo "OK: $(ls "$JNI") + $KOTLIN/uniffi/core_vault/core_vault.kt"

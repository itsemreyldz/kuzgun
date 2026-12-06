#!/usr/bin/env bash
# Builds core-vault for iOS (device + simulator) into CoreVaultFFI.xcframework and generates the Swift bindings.
# Run on macOS with Xcode installed.
#
#   rustup target add aarch64-apple-ios aarch64-apple-ios-sim x86_64-apple-ios
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
IOS="$ROOT/ios-client"
OUT="$IOS/.build-core"
GEN="$IOS/Generated"
XCF="$IOS/CoreVaultFFI.xcframework"

cd "$ROOT"
rm -rf "$OUT" "$GEN" "$XCF"
mkdir -p "$OUT/headers" "$GEN"

for t in aarch64-apple-ios aarch64-apple-ios-sim x86_64-apple-ios; do
  cargo build -p core-vault --release --features uniffi --target "$t"
done

# Bindings come from the compiled library itself (library mode): they cannot drift from the Rust API.
HOST_LIB="$ROOT/target/aarch64-apple-ios-sim/release/libcore_vault.dylib"
[ -f "$HOST_LIB" ] || HOST_LIB="$(ls "$ROOT"/target/*/release/libcore_vault.dylib | head -1)"
cargo run -q -p core-vault --features bindgen --bin uniffi-bindgen -- \
  generate --library "$HOST_LIB" --language swift --out-dir "$OUT/gen"

cp "$OUT/gen/core_vault.swift" "$GEN/core_vault.swift"
cp "$OUT/gen/core_vaultFFI.h" "$OUT/headers/"
cp "$OUT/gen/core_vaultFFI.modulemap" "$OUT/headers/module.modulemap"

# Simulator slice = arm64 + x86_64 fat archive.
lipo -create \
  "$ROOT/target/aarch64-apple-ios-sim/release/libcore_vault.a" \
  "$ROOT/target/x86_64-apple-ios/release/libcore_vault.a" \
  -output "$OUT/libcore_vault_sim.a"

xcodebuild -create-xcframework \
  -library "$ROOT/target/aarch64-apple-ios/release/libcore_vault.a" -headers "$OUT/headers" \
  -library "$OUT/libcore_vault_sim.a" -headers "$OUT/headers" \
  -output "$XCF"

rm -rf "$OUT"
echo "OK: $XCF  +  $GEN/core_vault.swift"

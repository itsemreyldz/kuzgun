# Windows variant of build-core.sh (PowerShell 5.1+).
# Needs: Rust + `cargo install cargo-ndk`, the three Android rustup targets, ANDROID_NDK_HOME and CMake.
$ErrorActionPreference = 'Stop'

$Root   = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$App    = Join-Path $Root 'android-client\app'
$Jni    = Join-Path $App 'src\main\jniLibs'
$Kotlin = Join-Path $App 'src\main\java'

if (-not (Get-Command cargo-ndk -ErrorAction SilentlyContinue)) { throw 'cargo-ndk missing: cargo install cargo-ndk' }
if (-not $env:ANDROID_NDK_HOME) { throw 'set ANDROID_NDK_HOME to your NDK directory' }

Push-Location $Root
try {
    cargo ndk -t arm64-v8a -t armeabi-v7a -t x86_64 -o $Jni build -p core-vault --release --features uniffi
    if ($LASTEXITCODE -ne 0) { throw 'cargo ndk failed' }

    $Lib = Join-Path $Jni 'arm64-v8a\libcore_vault.so'
    if (-not (Test-Path $Lib)) { throw "missing $Lib" }
    $Gen = Join-Path $Kotlin 'uniffi'
    if (Test-Path $Gen) { Remove-Item -Recurse -Force $Gen }

    cargo run -q -p core-vault --features bindgen --bin uniffi-bindgen -- generate --library $Lib --language kotlin --no-format --out-dir $Kotlin
    if ($LASTEXITCODE -ne 0) { throw 'uniffi-bindgen failed' }
    Write-Host "OK: $Jni + $Gen\core_vault\core_vault.kt"
}
finally { Pop-Location }

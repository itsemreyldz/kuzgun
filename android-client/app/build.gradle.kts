plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.plugin.compose")
    id("org.jetbrains.kotlin.plugin.serialization")
}

// One version for every client, written in the desktop app's configuration.
val appVersion: String = Regex(""""version"\s*:\s*"([^"]+)"""")
    .find(rootProject.file("../desktop-client/src-tauri/tauri.conf.json").readText())!!.groupValues[1]
val appVersionCode: Int = appVersion.substringBefore('-').split('.').fold(0) { code, part -> code * 100 + part.toInt() }

android {
    namespace = "com.kuzgun.browser"
    // GeckoView asks for 37.2; targetSdk stays until its behaviour changes are tested on a device.
    compileSdk {
        version = release(37) { minorApiLevel = 2 }
    }

    defaultConfig {
        applicationId = "com.kuzgun.browser"
        minSdk = 26
        targetSdk = 36
        versionCode = appVersionCode
        versionName = appVersion
        // A second copy beside the installed one, for trying a build without replacing it.
        System.getenv("KUZGUN_ID_SUFFIX")?.takeIf { it.isNotBlank() }?.let { applicationIdSuffix = it }
    }

    // The engine is large: one APK per processor type, only for those the core is built for.
    splits {
        abi {
            isEnable = true
            reset()
            include("arm64-v8a", "armeabi-v7a", "x86_64")
            isUniversalApk = false
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    buildFeatures { compose = true }

    packaging {
        // GeckoView ships its own native libs; keep them extractable and uncompressed-safe.
        jniLibs.useLegacyPackaging = true
    }
}

dependencies {
    val composeBom = platform("androidx.compose:compose-bom:2025.10.01")
    implementation(composeBom)
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-tooling-preview")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-extended")
    debugImplementation("androidx.compose.ui:ui-tooling")

    implementation("androidx.core:core-ktx:1.17.0")
    implementation("androidx.activity:activity-compose:1.11.0")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.9.4")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.9.4")
    implementation("androidx.work:work-runtime-ktx:2.10.5")

    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.10.2")
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.9.0")

    // Fingerprint and face, and reading QR codes from a photo.
    implementation("androidx.biometric:biometric:1.1.0")
    // biometric 1.1.0 brings an old fragment library whose activity results crash.
    implementation("androidx.fragment:fragment:1.8.9")
    implementation("com.google.zxing:core:3.5.3")
    // The live camera that reads a pairing QR code (decoding is zxing above; no Play services).
    val camerax = "1.5.1"
    implementation("androidx.camera:camera-core:$camerax")
    implementation("androidx.camera:camera-camera2:$camerax")
    implementation("androidx.camera:camera-lifecycle:$camerax")
    implementation("androidx.camera:camera-view:$camerax")

    // The browser engine.
    implementation("org.mozilla.geckoview:geckoview:161.0.20261130185826")

    // UniFFI's Kotlin bindings talk to libcore_vault.so through JNA.
    implementation("net.java.dev.jna:jna:5.17.0@aar")

    testImplementation("junit:junit:4.13.2")
    testImplementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.9.0")
}

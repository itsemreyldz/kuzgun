# UniFFI bindings are resolved by JNA through reflection on these classes.
-keep class uniffi.core_vault.** { *; }
-keep class com.sun.jna.** { *; }
-dontwarn java.awt.*
-keepclassmembers class * extends com.sun.jna.* { public *; }

# GeckoView
-keep class org.mozilla.geckoview.** { *; }
-keep class org.mozilla.gecko.** { *; }
-dontwarn org.mozilla.**

# kotlinx.serialization models
-keepattributes *Annotation*, InnerClasses
-keep,includedescriptorclasses class com.kuzgun.browser.model.**$$serializer { *; }
-keepclassmembers class com.kuzgun.browser.model.** { *** Companion; }
-keepclasseswithmembers class com.kuzgun.browser.model.** { kotlinx.serialization.KSerializer serializer(...); }

# WorkManager's Room database is created by reflection; R8 otherwise removes its constructor and
# the app dies in androidx.startup before showing anything.
-keep class * extends androidx.room.RoomDatabase { <init>(); }
-keep class androidx.work.impl.WorkDatabase_Impl { <init>(); }

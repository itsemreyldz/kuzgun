pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
        // GeckoView is only published here.
        maven { url = uri("https://maven.mozilla.org/maven2/") }
    }
}

rootProject.name = "kuzgun-android"
include(":app")

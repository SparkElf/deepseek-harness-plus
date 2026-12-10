pluginManagement {
    repositories {
        // google() 的实体源；maven.google.com 别名在部分网络不可达，显式 pin 实体 URL。
        maven(url = "https://dl.google.com/dl/android/maven2")
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        maven(url = "https://dl.google.com/dl/android/maven2")
        mavenCentral()
        maven(url = "https://maven.mozilla.org/maven2")
    }
}

rootProject.name = "dsh-plus-android-shell"
include(":app")

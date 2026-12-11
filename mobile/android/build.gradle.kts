// 内置 Kotlin 的 KGP 版本 pin：GeckoView 162 携带 kotlin-stdlib 2.4.21，
// AGP 9.5.3 默认 KGP 2.2.10 读不了 2.4.0 元数据；按 AGP 官方机制在 buildscript 声明 KGP 对齐。
buildscript {
    dependencies {
        classpath("org.jetbrains.kotlin:kotlin-gradle-plugin:2.4.21")
    }
}

plugins {
    // AGP 9.5.3：内置 Kotlin，要求 Gradle 9.6.0 / JDK 17，
    // 支持 compileSdk 37 + compileSdkMinor（GeckoView 162 aar-metadata minCompileSdk=37/minCompileMinorSdk=2）。
    id("com.android.application") version "9.5.3" apply false
}

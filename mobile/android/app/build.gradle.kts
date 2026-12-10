plugins {
    id("com.android.application")
}

// 单 ABI 分发（设计 ADR-2）：默认 arm64-v8a；模拟器冒烟用 -Pdsh.abi=x86_64。
val geckoAbi = (project.findProperty("dsh.abi") as String?) ?: "arm64-v8a"
// 中继/直连 URL 配置位：构建期 -Pdsh.relayUrl / -Pdsh.directUrl，运行期 intent extra 覆盖（见 ShellConfig）。
val relayUrl = (project.findProperty("dsh.relayUrl") as String?) ?: "https://www.tokensfree.eu.cc/bridge/"
val directUrl = (project.findProperty("dsh.directUrl") as String?) ?: ""
val edition = (project.findProperty("dsh.edition") as String?) ?: "public"
// 决策 B 体积实测对照位：true=JNI 压缩打包（APK 小、安装时解压），false=AGP 默认未压缩 mmap 打包。
val legacyPackaging = (project.findProperty("dsh.legacyPackaging") as String?) == "true"

android {
    namespace = "com.deepseek.dshplus.shell"
    compileSdk = 37
    compileSdkMinor = 2
    buildToolsVersion = "37.0.0"

    defaultConfig {
        applicationId = "com.deepseek.dshplus.shell"
        // GeckoView 162 manifest 合并器实测 minSdk=26（Android 8.0，设计风险 7 的 P0 实测答案）；
        // 低于门槛的老机不装壳，走降级 bundle 浏览器路径（设计 §3.3）。
        minSdk = 26
        targetSdk = 36
        versionCode = 1
        versionName = "0.1.0"
        ndk { abiFilters += geckoAbi }
    buildConfigField("String", "RELAY_BASE_URL", "\"$relayUrl\"")
    buildConfigField("String", "DIRECT_BASE_URL", "\"$directUrl\"")
    buildConfigField("String", "EDITION", "\"$edition\"")
    // 生物锁后台空闲阈值（秒）：构建期 -Pdsh.biometricIdleLockSeconds，运行期 intent extra 覆盖。
    val biometricIdleLockSeconds = (project.findProperty("dsh.biometricIdleLockSeconds") as String?) ?: "300"
    buildConfigField("int", "BIOMETRIC_IDLE_LOCK_SECONDS", biometricIdleLockSeconds)
    }

    buildFeatures { buildConfig = true }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    packaging {
        jniLibs { useLegacyPackaging = legacyPackaging }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            // 发布签名由分发管线注入（设计 §7.1 自建 feed + upload key 离线保管），公开仓不含 keystore。
        }
    }
}

dependencies {
    // 官方 GeckoView 分 ABI 构件，版本 pin（设计 ADR-2）；升级走 PR。
    implementation("org.mozilla.geckoview:geckoview-omni-$geckoAbi:162.0.20261204170453")
    implementation("androidx.activity:activity:1.9.0")
    // P1 生物锁（Class 3 强生物）与 FCM 推送；HMS Push Kit 经警官 overlay 注入，公开骨架不携带。
    implementation("androidx.biometric:biometric:1.1.0")
    implementation("androidx.fragment:fragment:1.8.5")
    implementation("com.google.firebase:firebase-messaging:24.1.0")
}

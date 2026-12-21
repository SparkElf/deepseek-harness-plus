import com.android.build.api.artifact.SingleArtifact
import java.io.File

plugins {
    id("com.android.application")
}

// 单 ABI 分发（设计 ADR-2）：默认 arm64-v8a；模拟器冒烟用 -Pdsh.abi=x86_64。
val geckoAbi = (project.findProperty("dsh.abi") as String?) ?: "arm64-v8a"
// 中继/直连 URL 配置位：构建期 -Pdsh.relayUrl / -Pdsh.directUrl，运行期 intent extra 覆盖（见 ShellConfig）。
val relayUrl = (project.findProperty("dsh.relayUrl") as String?) ?: "https://www.tokensfree.eu.cc/bridge/"
val directUrl = (project.findProperty("dsh.directUrl") as String?) ?: ""
val edition = (project.findProperty("dsh.edition") as String?) ?: "public"
// 决策 B（用户 2026-12-10 批准）：默认 JNI 压缩打包（useLegacyPackaging=true），arm64 单 ABI APK
// 实测 101.4MiB，安装时解压 ~190MB（GeckoView libxul 主导）；-Pdsh.legacyPackaging=false 回 AGP
// 默认未压缩 mmap 打包（体积对照位）。
val legacyPackaging = (project.findProperty("dsh.legacyPackaging") as String?) != "false"
// 体积门值单一来源 = gradle.properties dsh.apkSizeGateMiB（已批 110MiB）；缺失即配置错误，fail loud。
val apkSizeGateMiB = (project.findProperty("dsh.apkSizeGateMiB") as String?)
    ?: throw GradleException("缺少 dsh.apkSizeGateMiB（gradle.properties），体积门不可静默跳过")
// 固定签名：与已安装 0.1.5–0.1.8 的 debug 证书同 key（SHA-256 3681DD38…DC48），保证原地升级。
// keystore 不进仓库；未提供/不存在时回退 AGP 默认 debug 签名。
val fixedKeystorePath = System.getenv("DSHPLUS_KEYSTORE")?.takeIf { it.isNotBlank() }
    ?: "/root/.dsh/keys/dshplus-release.jks"
val fixedKeystore = File(fixedKeystorePath)
val fixedStorePassword = System.getenv("DSHPLUS_KEYSTORE_PASSWORD") ?: "android"
val fixedKeyAlias = System.getenv("DSHPLUS_KEY_ALIAS") ?: "androiddebugkey"
val fixedKeyPassword = System.getenv("DSHPLUS_KEY_PASSWORD") ?: fixedStorePassword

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
        versionCode = 11
        versionName = "0.1.10"
        ndk { abiFilters += geckoAbi }
    buildConfigField("String", "RELAY_BASE_URL", "\"$relayUrl\"")
    buildConfigField("String", "DIRECT_BASE_URL", "\"$directUrl\"")
    buildConfigField("String", "EDITION", "\"$edition\"")
    // 生物锁后台空闲阈值（秒）：构建期 -Pdsh.biometricIdleLockSeconds，运行期 intent extra 覆盖。
    // 默认 0 = 关闭（指纹锁为可选项，需要时用 -Pdsh.biometricIdleLockSeconds=300 构建或 intent extra 传入）。
    val biometricIdleLockSeconds = (project.findProperty("dsh.biometricIdleLockSeconds") as String?) ?: "0"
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

    signingConfigs {
        if (fixedKeystore.isFile) {
            create("dshplusFixed") {
                storeFile = fixedKeystore
                storePassword = fixedStorePassword
                keyAlias = fixedKeyAlias
                keyPassword = fixedKeyPassword
            }
        }
    }

    buildTypes {
        getByName("debug") {
            if (fixedKeystore.isFile) signingConfig = signingConfigs.getByName("dshplusFixed")
        }
        release {
            isMinifyEnabled = false
            if (fixedKeystore.isFile) signingConfig = signingConfigs.getByName("dshplusFixed")
        }
    }
}

// 体积门（决策 B）：每个 variant 的 assemble 完成后断言单 ABI APK ≤ 门值，超限构建立即失败。
// 门逻辑单一 owner = 零依赖 node 脚本 apk-size-gate.mjs（focused：node --test mobile/android/apk-size-gate.test.mjs）。
androidComponents {
    onVariants { variant ->
        val variantName = variant.name.replaceFirstChar { it.uppercase() }
        val apkDirectory = variant.artifacts.get(SingleArtifact.APK)
        val gateTask = tasks.register<Exec>("check${variantName}ApkSizeGate") {
            dependsOn(apkDirectory)
            executable = "node"
            // APK 路径执行期才确定：CommandLineArgumentProvider 惰性供参（Gradle 9 已移除 Project.exec）。
            argumentProviders.add(CommandLineArgumentProvider {
                val apks = apkDirectory.get().asFile.listFiles()?.filter { it.extension == "apk" } ?: emptyList()
                if (apks.size != 1) throw GradleException("APK 体积门：${apkDirectory.get().asFile} 下应恰有 1 个 APK 产物，实际 ${apks.size}")
                listOf(rootProject.file("apk-size-gate.mjs").absolutePath, apks.single().absolutePath, apkSizeGateMiB)
            })
        }
        tasks.matching { it.name == "assemble$variantName" }.configureEach { finalizedBy(gateTask) }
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

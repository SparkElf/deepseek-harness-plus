# Agent Note: 移动安卓 APK 体积门

Status: implemented

[English](2026-12-10-mobile-android-apk-size-gate.md) | 中文

## Problem

移动 P0 设计稿（`docs/design/mobile-p0-webview.md`）给安卓引擎的口径是 ~30MB，P0 实测推翻了该口径：arm64-v8a GeckoView AAR 94MB，仅 libxul.so 解压就 156MB。没有强制上限时，打包回归（JNI 未压缩、引入第二 ABI）会静默发出远超已批分发口径的 APK。设计稿决策 B 把门值留给 lead 以实测 APK 数字拍板；壳架构记录见 [mobile-p0-native-shells](../architecture/2026-12-10-mobile-p0-native-shells.zh.md)。

## Decision

用户 2026-12-10 批准：单 ABI 压缩打包 APK ≤110MiB（arm64 debug 实测 101.4MiB）。`useLegacyPackaging=true` 为默认；`-Pdsh.legacyPackaging=false` 回 AGP 未压缩 mmap 打包作对照位。门值落 `mobile/android/gradle.properties`（`dsh.apkSizeGateMiB=110`）；抬门值须用户批准并走 PR。门逻辑单一 owner = 零依赖 `mobile/android/apk-size-gate.mjs`；Gradle `check<Variant>ApkSizeGate` 任务在每个 variant 的 assemble 后运行（`finalizedBy`，覆盖 debug/release 与所有 ABI），超限构建立即失败并打印实测/门值/决策依据。压缩打包用安装时解压换下载体积（安装解压 ~190MB，libxul.so 主导）；分发说明如实披露安装占用。

## Alternatives considered

保留 AGP 默认未压缩 mmap 打包为默认会让 APK 增大约 libxul 解压差值（解压 156MB vs APK 压缩内 ~71MB），而自建 feed 分发的是 APK；否决为默认，保留为对照位。抬门值迁就未压缩打包被用户的 110MiB 决策否决。仅 CI 断言被否决，因为不存在 Android CI job；把门接进 assemble 让每次本地与未来 CI 构建都强制上限。

## Consequences

每次 assemble 都强制同一单 APK 上限；超限产物构建失败而非流入分发。安装占用（~190MB）大于下载体积（≤110MiB），须持续披露。门同样作用于 x86_64 模拟器构建：上限是单 ABI APK 口径，不是 arm64 专属。门脚本要求安卓构建机有 Node，冒烟夹具本就要求。

## Testing

`node --test mobile/android/apk-size-gate.test.mjs` 断言提交门值、非法门配置拒绝、恰好边界判定（110MiB 过、+1 byte 拒并带决策依据）、稀疏夹具上的 CLI 行为、构建接线与 README 披露。实跑 arm64-v8a `assembleDebug` 验证门在实测产物上通过，`-Pdsh.apkSizeGateMiB=1` 验证 fail loud 路径。

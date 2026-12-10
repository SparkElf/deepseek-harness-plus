# 警官构建注入位（Android）

[English](README.md) | 中文

本目录是警官 overlay 的落点，公开仓只保留本说明与 .gitignore，无任何实现文件。

- 注入方：私有仓 deepseek-harness-plus-police 的 overlay/inject.mjs（设计稿 §2.2/§5.3）。
- 注入内容：android-cert 原生模块（KeyStore 客户端证书 + TLS 双向认证），实现 CertPort 接口（../app/src/main/java/com/deepseek/dshplus/shell/NativePorts.kt），经 Gradle includeBuild / 源码集注入注册进 PortRegistry.certPort。
- P1 公开骨架已实现 BiometricPort（Class 3 强生物）与 FCM PushProvider；警官 overlay 另注入 HMS Push Kit provider（国内优先，设计决策 D），并把离线缓存 Config 置关、私钥 setUserAuthenticationRequired 与生物锁共用认证窗口。
- 注册后 cert.available / cert.signChallenge / cert.login 生效；未注入的公开构建分发器返回 unsupported（契约闭集错误码，无空实现）。
- edition 切换：警官构建以 -Pdsh.edition=police 注入 BuildConfig.EDITION，app.getInfo 随之返回 edition:"police"。
- 契约版本对齐：注入脚本 pin 公开仓 commit，bridgeProtocolVersion 握手保证错配即拒（设计稿 §9 风险 10）。

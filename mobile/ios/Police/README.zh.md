# 警官构建注入位（iOS）

[English](README.md) | 中文

本目录是警官 overlay 的落点，公开仓只保留本说明与 .gitignore，无任何实现文件。

- 注入方：私有仓 deepseek-harness-plus-police 的 overlay/inject.mjs（设计稿 §2.2/§5.3）。
- 注入内容：ios-cert 本地 Swift Package（SecIdentity + Keychain 客户端证书），实现 CertPort 协议（../DshShell/NativePorts.swift），经 Xcode 本地 Package 引用注册进 PortRegistry.certPort。
- P1 公开骨架已实现 BiometricPort（LAContext）与 APNs PushProvider；警官 overlay 把离线缓存 Config 置关，SecIdentity 私钥使用要求生物认证，与生物锁共用认证窗口。
- 注册后 cert.available / cert.signChallenge / cert.login 生效；未注入的公开构建分发器返回 unsupported（契约闭集错误码，无空实现）。
- edition 切换：警官构建把 Info.plist DSHEdition 置为 police，app.getInfo 随之返回 edition:"police"。
- 契约版本对齐：注入脚本 pin 公开仓 commit，bridgeProtocolVersion 握手保证错配即拒（设计稿 §9 风险 10）。

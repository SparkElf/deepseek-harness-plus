# 警官构建注入位（鸿蒙）

[English](README.md) | 中文

本目录是警官 overlay 的落点，公开仓只保留本说明与 .gitignore，无任何实现文件。

- 注入方：私有仓 deepseek-harness-plus-police 的 overlay/inject.mjs（设计稿 §2.2/§5.3）。
- 注入内容：harmony-cert DevEco 本地模块（HUKS 客户端证书），实现 CertPort 接口（../entry/src/main/ets/bridge/NativePorts.ets），经本地模块依赖注册进 PortRegistry.certPort。
- P1 公开骨架已实现 BiometricPort（userAuth ATL3）与 Push Kit PushProvider（pushService.getToken）；警官 overlay 把离线缓存 Config 置关，HUKS 私钥用户认证绑定与生物锁共用认证窗口。
- 注册后 cert.available / cert.signChallenge / cert.login 生效；未注入的公开构建分发器返回 unsupported（契约闭集错误码，无空实现）。
- edition 切换：警官构建把 DefaultAppPort 的 edition 注入为 police（构建期 buildProfileFields 或 overlay 源码替换），app.getInfo 随之返回 edition:"police"。
- 契约版本对齐：注入脚本 pin 公开仓 commit，bridgeProtocolVersion 握手保证错配即拒（设计稿 §9 风险 10）。

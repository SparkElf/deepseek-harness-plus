# Agent Note: 警官 edition 以 file 源声明投影，仅在警官构建机可解析

Status: implemented

[English](2026-12-11-police-edition-file-source-projection.md) | 中文

## 问题

警官 edition 挂载 `@sparkelf/dsh-cert-login`，其实现在私有仓 deepseek-harness-plus-police，永不发 npm。edition 门禁（`assertEditionBundlesResolve`）要求每个 bundle 行在其投影依赖内可解析——公开 CI 对私有路径无法满足该要求，也不得假装满足。

## 决策

edition 可声明 `sources`：bundle 行名 → 相对 distribution 目录的 `file:` specifier 映射。解析期校验要求非空 `file:` 形式且名字是该 edition 的 bundle 行之一。`projectEdition` 把每个 source 写入投影依赖，警官 profile 经 pnpm `file:` 协议物化私有包；bundle 行按普通投影键解析。

可解析性按环境切分，保持门禁语义不破（每个 edition 在**其构建环境**内可解析）：

- 公开 CI（无标记）：只验 specifier 形式，绝不 stat 私有路径。只有 `police` edition 可声明 sources；其他 edition 携带 sources 或 file 源行即失败。
- 警官构建机（`DSH_POLICE_BUILD=1`）：额外把每个 `file:` 路径相对 distribution 目录解析，要求该处有 `package.json`。

公开 distribution 声明 `police`：个人版基线裁掉 `dshmarket`（公开插件市场不上警官设备）加 cert-login 行；`relay-cert-verifier` 不进 Host bundles——它注入中继部署的 `externalAuth['cert']`。裁剪清单随私有包名定稿（`@sparkelf/dsh-cert-login`、`@sparkelf/dsh-relay-cert-verifier`）；更深的警官裁剪走私有 overlay。

`verify-plus-governance` 机械断言隔离不变量：police edition 存在且 cert-login 源为非空 `file:`；personal/team/intranet-team 无警官行、无 sources；三个注入位（`mobile/android/police`、`mobile/ios/Police`、`mobile/harmony/police`）只跟踪 README/.gitignore 文档——实现文件只经构建时 overlay 到达。

## 验证

`edition-bundles-resolve.spec.ts` 覆盖：公开 CI 形式接受、非 file/空 specifier 拒绝、source 非 bundle 行拒绝、公开 edition 带 sources 拒绝、警官环境路径解析（先缺后有）、投影依赖/bundle 切分。`verify-plus-governance` 对真实 distribution 跑隔离断言。

# Agent Note: 警官 edition 以 file 源声明投影，仅在警官构建机可解析

Status: implemented
Archived: 2026-12-17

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

## 曾考虑的替代方案

**把私有实现发布到 npm。** cert-login 实现永不离开私有仓 deepseek-harness-plus-police；已批隔离边界让公开仓只留接口契约、插件槽与 edition 投影。发布包会把警官实现带进公开产物。

**豁免警官行的可解析门禁。** 公开 CI 跳过或假装解析会破坏门禁语义——每个 edition 在其构建环境内可解析——并假装私有路径可解析。环境切分让公开 CI 只验形式，警官构建机标记下要求真实路径解析。

**把 `relay-cert-verifier` 挂为 Host bundle 行。** 该 verifier 注入中继部署的 `externalAuth['cert']`，不进 Host bundles；把它挡在公开 Host 投影外保住该部署边界。

**警官基线保留 `dshmarket`。** 公开插件市场不上警官设备，警官 edition 从个人版基线裁掉它；更深的警官裁剪走私有 overlay。

## 后果

公开 CI 只验 specifier 形式、绝不 stat 私有路径；警官构建机（`DSH_POLICE_BUILD=1`）经 pnpm `file:` 协议物化私有包。门禁语义保持不破，`verify-plus-governance` 机械断言隔离：公开 edition 无警官行、无 sources，三个注入位只跟踪文档。

警官 profile 只能在私有 checkout 位于声明相对路径处构建；公开 npm 安装不含 cert-login 行。只有 `police` edition 可声明 sources——其他 edition 携带 sources 或 file 源行即失败。公开仓只验形式与隔离；实机证书登录在警官构建机注入后验证（P0 设计稿验收判据），更深裁剪留在私有 overlay。

## 验证

`edition-bundles-resolve.spec.ts` 覆盖：公开 CI 形式接受、非 file/空 specifier 拒绝、source 非 bundle 行拒绝、公开 edition 带 sources 拒绝、警官环境路径解析（先缺后有）、投影依赖/bundle 切分。`verify-plus-governance` 对真实 distribution 跑隔离断言。

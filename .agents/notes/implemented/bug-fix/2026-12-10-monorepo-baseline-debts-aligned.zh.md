# Agent Note: Monorepo 基线债把消费层与门禁对齐到配套官方基线

Status: implemented

[English](2026-12-10-monorepo-baseline-debts-aligned.md) | 中文

## 问题

master 上有六个基线门禁红灯，均非本轮引入：`verify-package-dependencies` 拒绝技能中心未分类的 `credentialRef` 导入；`verify-config-catalog` 带着技能中心的过期源码行号；`verify-agent-note-format` 因响应格式 note 缺 Alternatives 节而拒绝；Python SDK 测试导入 SDK 源码从未导出的 `ApprovalRequestParams`/`CommandExecution`；每个 downstream 插件的独立 `tsc -p tsconfig.build.json` 对 workspace base 声明互操作失败；多数可发布 downstream 插件没有 `prepublishOnly` 守卫，尽管[发布链决策](../process/2026-12-10-publish-downstream-plugins-from-monorepo.zh.md)要求每个插件指向移植后的 guard。

## 决策

每笔债在根因处关闭，以配套官方基线（v0.2.3-alpha.4 发行合并处的 `upstream-official/master`）为对齐权威：

- `credentialRef` 与 `credentialKey` 并列登记入 `@deepseek-ai/dsh-credentials` 的 `PEER_REQUIRED_HOST_EXPORTS`：技能中心经注入的 credential 服务解析其配置的 skills.sh token，ref 助手随该 peer。manifest 已声明该 peer，无需改 section。
- config catalog 由 `gen-config-catalog` 再生，绝不手改。
- 响应格式 note 双语补上 Alternatives 节，备选全部取自记录中的推迟与拒绝；配对 sidecar 重录。
- Python SDK 源码（`__init__`、`api`、`client`、`models`）、runtime carrier 的滞后文件、三个纯滞后测试文件逐字节对齐配套官方基线。`test_smoke_model.py` 取官方版并保留其两个 plus 独有 snapshot 测试，其一随当前 `SESSION_FORMAT_VERSION` 为 4 从 v2/v3 代对推进到 v3/v4。test 组补官方 `Pillow` 钉版。
- downstream 插件构建是 artifact 面消费层：每个红插件的 `tsconfig.build.json` 经 `node_modules` 构建声明解析 workspace 依赖（显式 `paths` 对象，无需钉版处为空），把 `react`/`react-dom` 类型解析钉到 workspace 根的单一 React 19 副本，并按其面补 `jsx`/`rootDir`。红插件中过期的 `@deepseek-ai/*` 精确版本 devDependencies 转 `workspace:*`，使每个 base 包只有单一模块身份；slot 增广指向 `SlotMap` 词汇所在的 `/client` 子路径。在插件非 `strictNullChecks` 构建下，判别守卫用显式 `=== false`/`=== true`/`typeof` 形式，因为真值与 `=== null` 收窄在该设置下不收窄。插件代码适配当前 base API：knowledge-base launcher 经其文档化的 unknown 返回 `get` 读服务，query-result 分析子会话在注册的 agent preset 下运行（persona 与无工具组成由 preset 拥有，`startActivation` 带 `delivery: 'caller'`），其分页读取走批量 `tools.execute` 面。chart 的 host 测试挂载当前 system prompt 所 inject 的 session-projection 前置服务，并经批量 `tools.execute` 与 `getAll` 面断言；knowledge-base 的 wiring 测试跟随 launcher import 的合并 type 形式。
- 每个可发布 downstream 插件（25 个缺失，0 个坏路径）声明指向 `scripts/release/plugins/prepublish-guard.mjs` 的 `prepublishOnly`。
- rebase 到 skill-authoring 发行时暴露该发行引入的另两处基线红：carrier 测试的 `Array.isArray` 守卫对 readonly 数组联合不收窄，改经 `'candidates' in listed` 判别读 observation；bundled-rank 常量 `BUNDLED_SKILL_RANK` 入 peer-required 分类，因为 carrier 的 provider rank 必须与已安装 skill registry 的 bundled rank 一致。
- architecture 词预算从 2410 抬到 2440：工厂默认预设组合回退散文是持久架构内容，旧上限早于它。

## 备选方案

**把 `credentialRef` 分类为 safe host export。** 拒绝：新增 safe 条目须人工显式审查，且消费方使用注入的 credential 服务，这正是 `credentialKey` 已记录的 peer-required 先例。

**把 Python 测试或 import 补丁到滞后的 SDK。** 拒绝：测试已与十二月官方基线一致；仓库把滞后消费层整体对齐到 upstream 自洽机制，而不是给个别调用点打补丁。

**为 downstream 构建恢复 source 面 `paths` 或放宽 `strict`。** 拒绝：发布插件构建消费构建声明，且任务禁止放宽 strict；收窄失败在现有编译器设置下用显式判别形式修复。

**从分析子会话启动中丢掉 `persona`/`toolFilter`。** 拒绝：那会静默放宽子会话工具并丢失 persona。当前 base 由选定 agent preset 拥有两者，故插件改为注册 preset。

**只给债报告点名的 5 包补守卫。** 拒绝：实证盘点为 0 条坏路径、25 个可发布插件缺守卫；已记录的发布链决策覆盖每个插件。

## 后果

六个门禁通过，21 插件 downstream `tsc` sweep 干净，keyless Python 套件通过（368 passed、54 skipped）。发布插件 tarball 经移植门禁展开新增的 `workspace:*` dev spec。query-result-analysis 现要求 `agentPresets` 服务并注册两个 preset；其分析子会话经 preset 组成保持无工具。已绿插件的既有钉版不动。

## 验证

`verify-package-dependencies`（120 包）、`verify-config-catalog`、`verify-agent-note-format`、全仓 typecheck（5 门）与 build（10 门）、keyless `uv run --python 3.10 --group test --project python/sdk pytest` 套件、21 插件 `tsc-compat -p tsconfig.build.json` sweep（各 0 错）、受影响 downstream 插件套件（knowledge-base、chart、sql-workbench、mobile-bridge）、以及守卫在每个受守卫插件目录对裸 publish 的响亮拒绝。
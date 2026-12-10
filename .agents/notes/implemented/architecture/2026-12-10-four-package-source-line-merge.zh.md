# Agent Note: 四个暂缓插件包合并到归档源仓线

Status: implemented

[English](2026-12-10-four-package-source-line-merge.md) | 中文

## 问题

monorepo 对归档仓 `SparkElf/dsh-plugins-plus` 线的收编同步（#758，源仓 master `fa2d435`）刻意暂缓了四个包，它们的 monorepo 副本带有源仓线从未有过的团队功能：`artifact-app`（外部驾驶舱注册表发现与 Host Playwright 登录 broker）、`credential-manager`（broker 读取的 Host-only `credentialManager` 服务接缝）、`dataops-managed`（门户品牌 Host 权威、`wanxiang-ai-admin` 技能、初始密码一次性回显、`dataops_api_docs` 向管理员披露）、`supervisor`（dataops-web profile 挂载的 Host 恢复端点包装）。因此每个包都有两条分叉的源码线，而源仓已归档：不会再有上游提交。

## 决策

逐包做三方合并：以归档源仓 HEAD 为底、monorepo 副本为功能归属方，保留全部 monorepo 独有行为并取入全部源仓线演进。合并后版本为 `artifact-app` 0.1.16、`credential-manager` 0.1.5、`dataops-managed` 0.4.7、`supervisor` 0.1.23。

`supervisor` 保留两种重启续跑语义，由 manifest 字段 `sessionRecovery: "endpoint" | "auto-resume"` 选择。`endpoint` 保留针对 Host 包装路由的受控重启 capture/recover 编排；`auto-resume` 是源仓线的 daemon-only 运行时，续跑由 Web profile 的 `session-auto-resume` bundle 负责。字段缺省解析为 `endpoint`，因为 dataops-web 的 manifest 写入者在本仓之外、其现有 manifest 不带该字段；未知取值在加载时显式报错。Host 包装（`src/index.ts`、`src/invariant.ts`、`cordis.patch.yml`）继续为 dataops-web 组合发布。源仓线的 `portQuery` 端口过滤修复（16 KiB `ss` 尾部截断回归）与 systemd `KillMode=process` drop-in 一并同步。

`dataops-managed` 以 monorepo 品牌线为单一权威：Host 读取门户公共品牌设置，工作区渲染自己的 `platform/workspace_brand_name` 并以内置默认回退，门户的 `platform/brand_name` 绝不命名工作区。源仓线的 `document.baseURI` per-tab 路由经 `tabUrl` 重新接线进品牌客户端。源仓线的两个发布门禁 spec（`publish-workspace-gate`、`package-main-gate`）并入本包，跑在[从 monorepo 发布 downstream 插件](../process/2026-12-10-publish-downstream-plugins-from-monorepo.zh.md)所拥有的 `scripts/release/plugins/` 发布链上；其导入与合成 monorepo fixture 使用该链扫描的嵌套 `packages/<group>/<pkg>` 布局。

`artifact-app` 保留外部驾驶舱注册表工具、路由、面板与 broker，取入源仓线的 copilot/ask/shares 面、lossless-JSON grant 应答与 standalone copilot IIFE 产物。其 `tsconfig.json` 启用 `strictNullChecks` 与 `noImplicitAny`——源仓线代码编写时所依的两个开关；合并树编译干净。

## 备选方案

保留分叉能保住团队功能，但让每个包的两个归属方对着一条仍在被消费 pin 引用的归档线继续漂移。原样取源仓 HEAD 会丢掉 dataops-web profile 消费的团队功能。supervisor 若把 `sessionRecovery` 缺省设为 `auto-resume` 会破坏每一份现有 dataops-web manifest；启动时探测恢复端点则与插件激活相对监听端口的时序竞态。显式 manifest 字段记录的是 profile 组合决策。品牌线若保留源仓的纯客户端偏好，会丢掉工作区今天渲染的门户驱动名称与 Logo。

## 后果

- `downstream/release-manifest.json` 在 `localPackages` 与 `packages.plugins` 记录合并版本；`profilePinStatus` 变为 `mismatch`，名义 npm pin 保持源仓线版本——与 #758 相同的惯例。dataops-web profile 经 `workspace:*` override 消费这些包，profile 取到合并无需 npm 发布。
- 把合并版本发布到 npm 并移动 edition pin 是独立的发布批次决策。消费合并版 supervisor 且挂 `session-auto-resume` 的 profile 必须在其 supervisor manifest 写入 `sessionRecovery: "auto-resume"`；个人线 manifest 写入者须在任何 pin 移动前补上该字段。
- `downstream verify` 仍因两处 master 存量漂移失败（`upstream.lock` revision 对 `dshPlus.sourceBase`、`release-manifest.plus.version` 对 bundle 版本）；本合并不新增失败，这两处字段归发布批次。
- 本合并落在发布链 rewire（#761）之上：包的 `prepublishOnly` 指向 `scripts/release/plugins/prepublish-guard.mjs`，根入口为 `publish:plugin`。本合并最初携带的独立仓布局脚本移植被该链取代并移除。
- `dataops-managed` 将 `@types/react` 对齐到 ~19.3.2（根与 primitives 的类型宇宙），`artifact-app` 声明包级 `@testing-library/react` 使其 React 18 测试以单一 React 副本渲染，沿用 `chart` 包惯例。

## 验证

隔离 worktree 内逐包：`credential-manager` build + 23 vitest 测试；`dataops-managed` build（tsc + tsdown）+ 266 vitest 测试（含适配到 monorepo 发布链的门禁 spec）；`artifact-app` build（index/client/copilot）+ 135 vitest 测试 + typecheck 绿；`supervisor` build + 三入口 `node --check` + 15 node 测试（覆盖两种恢复模式、跨模式 reload、未知取值显式报错）+ `pack:check`（29 文件）。`verify:plus-governance` 绿；`downstream verify` 失败集与 master 基线完全一致；双语 README 配对已重录。

## 相关

- [DataOps 变体声明其完整插件集](2026-10-30-dataops-variant-plugin-set.zh.md)——本合并保持可消费的 profile 组合。
- [收编 dsh-plugins-plus 包进 monorepo](../process/2026-12-10-adopt-plugins-plus-into-monorepo.zh.md)——为本次合并暂缓这四个包的同步。
- [Plus 挂载 LiveShare 与会话自动续跑，并退役 Supervisor 恢复](2026-12-06-plus-liveshare-auto-resume-supervisor-recovery.zh.md)——部分取代：Plus 各版本仍以 auto-resume 为唯一续跑归属方，合并后的 supervisor 包同时为 dataops-web 提供 endpoint 模式。
- [从 monorepo 发布 downstream 插件](../process/2026-12-10-publish-downstream-plugins-from-monorepo.zh.md)——合并后 spec 所跑的发布链。

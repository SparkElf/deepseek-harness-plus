# Agent Note: 主动型智能体总开关

Status: implemented

[English](2026-12-09-proactive-master-toggle.md) | 中文

## 问题

主动 agent 设计（已批方案 §2.6）要求通用设置里一个读写 `proactive.enabled` 的 switch，暂停主动型自动化而不碰普通记忆、记忆守护与日常召回。proactive 包、知识库感知 gate 与开关本身是三个独立 release，开关必须在目标包可能未挂载时仍驱动联动，且不加 import 边。

## 决策

新 Plus 包 `@sparkelf/dsh-proactive-toggle` 拥有 settings key 与设置行；proactive 包拥有联动执行者。

- **settings key 即 volatile Config。** host 半区是函数插件，以 entry id `proactive` 挂载；其 `enabled: boolean` volatile 字段（默认 `true`）就是 settings namespace 字段本身，经现成 configuration forms 实时编辑。`loader/volatile-update` 监听器对每次被接受的变更只应用一次联动。
- **执行者优先，兜底其次。** proactive 包的 `proactiveAgent` 服务挂载时，`applyEnabled(enabled)` 是 schedule 暂停/恢复、bundled 技能 invocation、感知门控与 toggle summary 的唯一执行者；经 `ctx.get` 结构化消费，两个 release 保持解耦。缺席时兜底只暂停/恢复标题以约定前缀 `proactive:` 开头的 schedule，并在个人 `proactive-agent/summary/` 目录记一份 summary；技能与感知门控始终由各自包自读 settings key。
- **设置行模式复用。** client 半区沿用 `ui-action-cards` 通用设置行：`configForms.get('proactive')`、`whileServed` 门控的 `settings.general.item` 注册、被接受值回显与写入被拒/失败错误、八语词典。`settings.configure({ auto: false })` 使 entry 不生成重复插件页。

## 备选方案

- **由开关改写技能 `disable-model-invocation` frontmatter。** 弃：proactive-agent 技能是 bundled provider 技能，其 invocation 由所属包按 settings key 门控；改写已安装包文件会与该门控及技能中心自己的开关打架。
- **在 proactive 包内声明 key。** 弃：该包缺席时开关仍须存在并持久化 key，且知识库 gate 读同一 key；单一 owner（本包）避免双声明。
- **把行放进 `ui-settings-general`。** 弃：通用设置分区的文档化所有权约定功能行归功能插件。

## 后果

- `proactive:` 标题前缀是跨包协议常量：proactive schedule 携带它，守护与普通任务绝不携带。
- 兜底 summary 按个人版 `local` 记忆用户落盘；执行者路径无此假设。
- 未挂 proactive 包的 edition 仍显示开关；无前缀 schedule 时兜底不改任何任务也不写 summary。

## 测试

host spec 经真实 Loader（`liveConfig`）启动插件并断言：默认 `true`、每次被接受变更只调执行者一次且兜底不动、值未变不操作、兜底 scope 隔离（守护/普通/ended 任务不动）、重新开启恢复、被拒编辑记日志、兜底 summary 有/无。client spec 断言行注册、namespace 门控、写入接线、卸载清理，以及 switch 的被接受值/错误/禁用行为与中文设计文案。

## 相关

- 主动 agent 终稿 §2.6（设计权威，`/root/projects/reports/proactive-agent-final-plan.md`）。
- 兄弟任务：`p1-proactive-package`（执行者、schedule、技能、summary 单写者）与 `p1-kb-perception`（读同一 key 的感知写入/召回 gate）。
- [Proactive resident 会话身份](../bug-fix/2026-12-10-proactive-resident-session-identity.zh.md)——开关 reconcile pass 在其下按 id 认领 resident 的布线。

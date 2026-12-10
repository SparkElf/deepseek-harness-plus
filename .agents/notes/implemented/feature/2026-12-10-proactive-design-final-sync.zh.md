# Agent Note: 主动 agent 设计文档——monorepo 收编与终稿对齐

Status: implemented

[English](2026-12-10-proactive-design-final-sync.md) | 中文

## Problem

proactive-agent 设计文档（主稿、汇总索引、历史归档与 25 件逐任务生产级 prompt）在 monorepo 收编插件包时留在了已归档的 `SparkElf/dsh-plugins-plus` 仓库；monorepo 只有 downstream 技能镜像。主稿与索引仍描述终稿前的存储设计——meta `maturity` 扩列、`prospective_cues` 表、`proactive_proposals` 队列表、轨 C cue 匹配器、每日预算闸、单条心跳 schedule——与已批准的六部分终稿（`reports/proactive-agent-final-plan.md`）背离。25 件任务文件头部指向的章节号（§2/§4/§7/§8/§12/§13）在重排后的主稿中已不存在。

## Decision

- **带来源署名的收编。** 三份文档与 `references/tasks/` 设计侧副本迁入 `docs/design/`（主稿、历史归档、索引在 `docs/design/`；任务副本在 `docs/design/proactive-agent/references/tasks/`，即终稿点名的路径）。内容除白空格门禁要求的 EOF 换行规范外与归档源逐字节一致。历史归档保持冻结。
- **主稿对齐（双语 §1–§10）。** 存储收敛 0 新表：感知文件夹维度、cue 落普通记忆（`tags=[cue, conditional]`+aliases/keywords 写入扩写、仅 pull 召回）、`proactive-agent/` 四文件夹文件系统账本（五类型子目录、零 status 字段）、检索三参+索引接入四改。触发和调度=轨 A dream 扩展+轨 B 一句 prompt Idle Planner+多 schedule 投同一常驻心跳会话+30m 巡检心跳+webhook 事件。护栏收敛三道（不建预算闸；prompt 自律）。交付用 5 种 intent_type 与 auto-resume 同型 API。显式写明通用设置启用开关 `proactive.enabled` 与技能挂载不依赖 sourceBase/resourceBase 变更。
- **门禁合规走最小政策面。** 主稿与历史归档为单文件双语构造，加入配对豁免清单既有类目。索引与 25 件任务副本是已发布技能内容的中文权威镜像（技能树本就在配对范围外），清单按结构性类目「中文权威技能内容镜像」豁免，不造第二翻译权威。`verify-concrete-terms` 排除冻结历史归档，镜像其既有 `.agents/notes/archived/` 冻结类目；归档措辞除白空格规范（EOF 换行、一处锚点后补空行）外保持冻结。
- **索引与头部同步。** 索引默认值按终稿 §4.2（个人=A1/A2+B1+14；群聊加 1/2）；文件夹口径 8 类（06 记忆演进归守护）；设计副本与 downstream 技能镜像的 25 件头部指针重定向终稿六部分章节。

## Alternatives considered

- **文档留在已归档 plugins 仓。** 否决：仓库只读，且终稿引用仓内路径。
- **主稿重编号为六部分结构。** 否决：索引、历史锚点与交叉引用使用 §1–§10；内容对齐保留编号。
- **本批重写任务 prompt 正文到新存储。** 超出指派范围：本批覆盖头部、索引与主稿；prompt 正文随技能包发布。

## Consequences

- `docs/design/proactive-agent.md` 是终稿的仓内双语展开；终稿文件仍是口径权威。
- 设计侧任务副本与 downstream 技能镜像逐字节一致；索引文件链接指向设计副本。
- 任务 prompt 正文仍使用旧账本表名（`proactive_promises`、`prospective_cues`）；其对齐属独立的技能发布批次。

## Testing

- 源仓恢复归档状态前跑 `validate-skills`：25 技能文件 ok。
- 官方 `verify-md-links` 检查函数覆盖改动语料：53 文件 0 broken；迁移后全仓 `verify-md-links` 与 `doc-quick` 门禁套件运行。
- `diff -rq` 证明设计副本、downstream 镜像与归档源逐字节一致。

## Related

- [主动 agent 总开关](2026-12-09-proactive-master-toggle.zh.md) owns the `proactive.enabled` settings key and linkage executor.
- 历史归档：`docs/design/proactive-agent-history.md`（冻结）。

# @sparkelf/dsh-dolphinscheduler

[English](README.md) | 中文

DolphinScheduler 运维技能包（DeepSeek Harness bundle）。挂载后技能中心出现
`dolphinscheduler-ops`：版本探测先行、按版本路由 REST API curl 模板
（3.3 主路径 `workflow-*`，2.x/3.2 回退 `process-*`），覆盖项目、工作流定义、
上线下线、cron 定时、手动运行、实例查询、任务日志、补数、重跑、停止与删除清理。

## 形态

- **零新造工具面**：包只注册一个 bundled 技能；一切 API 调用是 references 里的
  curl 模板，由 Agent 现有 shell 工具执行，不经 API 连接器。
- **薄主文件**：`skills/dolphinscheduler-ops/SKILL.md` ≤150 行，只放触发词、
  安全铁律、版本探测与路由表；7 个 references 按需加载。
- **安全铁律**：生产启动/停止/重跑/删除/补数逐次用户批准；token 凭据只放
  gitignored 文件，禁打印禁截图。

## 验证

- `tests/api-contract.test.ts`：stateful mock DS 3.3 server，逐字执行 references
  的 bash 模板，断言 login→项目→定义→定时→运行→补数→日志→实例操作→清理全链、
  token 头、201 创建、分页包络与版本路由三分支（v33/v2/unknown）。
- `tests/skill.test.ts`：注册元数据、主文件行数/按需门禁、refs 链接完整性、
  凭据纪律、发布文件集。
- 实机：apache/dolphinscheduler-standalone-server **3.3.1**（官方未发布 3.3.0
  final 镜像；3.3.x 内 API 一致，端点已逐一对照 3.3.1 官方源码）Docker 全链
  实操 + DS UI 截图对照。

## 安装

profile bundle 挂载（`dsh.bundle.patch` → cordis insert），或
`pnpm add @sparkelf/dsh-dolphinscheduler` 后按 DSH 插件装载流程启用。

## 许可

Apache-2.0。参考的 DolphinScheduler 官方源码为 Apache-2.0（Apache 软件基金会）。

---
name: memory-task
summary: 记忆任务的查看、新建、修改、复制、安装与智能体绑定
description: "查看、新建、修改、删除、复制 DSH 记忆任务，把内置推荐任务安装到本地，或把记忆任务绑定到智能体记忆策略时使用。用户说「新建记忆任务」「看看有哪些记忆任务」「安装记忆守护/主动感知任务」「给这个智能体配记忆任务」「记忆任务市场」时先读本技能，再按任务读对应参考。English triggers: list, create, edit, delete, copy, install or bind DSH memory tasks, memory task market, per-agent memory policy. 不触发：配置智能体的其他字段（那是 agent-authoring）；写记忆本身（那是 memory）；编写 DSH 技能（那是 skill-authoring）。"
sections:
  - ref: references/tasks.md
    tools: [memory-task]
  - ref: references/market.md
    tools: [memory-task]
  - ref: references/binding.md
    tools: [memory-task]
---

# 记忆任务（Memory Task）

记忆任务是智能体可绑定的技能式指令集：主动感知观察（perception）、记忆抽取（extract）或整理（organize）。每条任务有名称、一句话介绍（`description`）、提示词与启用开关，**没有定时频率或触发方式**；绑定到智能体的记忆策略后，由主动感知（proactive-agent）的常驻心跳及其 `proactive:` 调度触发执行。内置任务由包内置目录提供、只读；要修改或绑定，先安装到本地或复制成本地任务。

本技能负责记忆任务本体的管理。记忆任务相关的模型工具默认隐藏，**读到本技能对应的参考文件后才会解锁**（`sections` 把 `memory-task` 工具组绑定到下面三份参考）；只加载本技能正文不会解锁工具。

## 什么时候用

- 要看当前有哪些记忆任务、某个任务是什么类型/维度；
- 要新建、修改、删除或复制本地记忆任务；
- 要把内置推荐（记忆任务市场）任务安装到本地、查安装状态；
- 要给某个智能体绑定或解绑记忆任务。

## 按任务选参考

| 你的任务 | 读哪份参考 | 会得到什么 |
|---|---|---|
| 列表、新建、修改、删除、复制记忆任务；字段校验与工具参数 | [references/tasks.md](references/tasks.md) | `memory_task_list/create/update/delete/copy` 的参数、输出与校验规则 |
| 记忆任务市场与安装到本地：内置目录、`installedFrom`、持久卷目录 | [references/market.md](references/market.md) | 市场安装语义、`memory_task_install`、本地存储目录配置 |
| 绑定到智能体记忆策略：`memoryPolicy.taskIds`、执行归属与主动能力开关 | [references/binding.md](references/binding.md) | `memory_task_bind`、绑定规则、与主动感知调度的关系与界面入口 |

加载参考用 `skill` 工具的 `ref` 参数，例如 `skill({ name: "memory-task", ref: "references/tasks.md" })`；运行环境里的 `skill` 工具没有 `ref` 参数时，直接读取对应文件。读到任意一份参考都会解锁 `memory-task` 工具组。

## 必须遵守的规则

- **先安装再绑定**：内置任务只读，不能直接绑定到智能体；先用 `memory_task_install` 安装成本地副本（或 `memory_task_create` 新建本地任务），再用 `memory_task_bind` 绑定。`memory_task_bind` 会拒绝未安装的内置任务 id。
- **内置任务不可改不可删**：内置目录与已安装副本不是同一条记录——安装会新建一条 `builtin: false` 的本地任务（带 `installedFrom` 标记原内置 id），副本可编辑、可删除、可绑定；原内置任务保持只读。
- **perception 与 extract/organize 字段互斥**：perception 任务必须至少选一个感知维度（`dims` 1–9）且 `types` 为空；extract/organize 任务必须至少选一种记忆类型（`preference`、`lesson`、`fact`、`episodic`、`sop`）且 `dims` 为空。
- **任务不带定时频率**：记忆任务是技能式指令集；不要为任务设置运行时间或周期，触发由主动感知（proactive-agent）心跳与调度统一管理。历史记录里残留的 `trigger` 字段会在读取时被忽略。
- **一句话介绍展示在卡片上**：`description` 是可选的一句话介绍（最多 200 字），展示在任务卡片标题下；未填写时卡片回落到提示词的第一句，旧任务没有该字段时照常读取。
- **绑定即引用**：绑定只更新智能体的 `memoryPolicy.taskIds`，不创建单独的调度自动化任务；取消绑定只解除引用，不删除任务。旧的每任务自动化任务在同步/启动时会被暂停或清理。
- **删除是解绑并清理**：不要用删除代替停用；只想停止执行可把任务 `enabled` 置为 false 或从智能体绑定中移除。

## 相关技能

- `agent-authoring`：智能体本身的创建、字段、记忆隔离与自身画像。
- `memory`：记忆守护会话、抽取与整理的执行准则（记忆任务提示词里通常会引用它）。
- `skill-authoring`：编写或修改 DSH 技能本身。
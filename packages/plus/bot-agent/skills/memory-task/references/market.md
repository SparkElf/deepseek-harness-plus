# 记忆任务市场与安装到本地

本参考对应 `memory_task_install`，并说明内置目录、安装状态与本地持久化目录。读到本文件即可解锁 `memory-task` 工具组。

## 市场是什么

「记忆任务市场」展示包内置推荐的记忆任务目录（共 28 个）：`memory-guardian`（记忆守护整理）、`memory-extract`（记忆抽取）、`proactive-heartbeat`（主动感知心跳）以及 25 个 proactive-agent 任务（`proactive-01`…`proactive-17`、`proactive-22`…`proactive-26`、`proactive-a1`、`proactive-a2`、`proactive-b1`）。

内置目录任务本身只读（`builtin: true`），不能被智能体直接引用；用户需要**安装到本地**，市场会创建一条可编辑的本地副本：

- 新任务 `builtin: false`，带 `installedFrom: <内置 id>`，并复制内置任务的名称、一句话介绍（`description`）、提示词、类型与维度/记忆类型；
- 出现在「个人」页签，可在智能体详情的「记忆策略」中绑定；
- 同一个内置任务重复安装是幂等的：已有 `installedFrom` 相同的本地副本时直接返回该副本（`created: false`）。

## `memory_task_install`

参数：

| 参数 | 类型 | 说明 |
|---|---|---|
| `id` | string（必填） | 内置市场任务 id，例如 `memory-guardian`、`memory-extract`、`proactive-heartbeat`、`proactive-14` |

输出 `{ task, created }`：`task` 是本地安装副本（含 `installedFrom` 与内置任务的 `description`），`created` 表示本次是否新建。

- 传未知 id → 报错。
- 传本地任务 id → 报错（只能安装内置市场任务；修改本地任务直接 `memory_task_update`，复制用 `memory_task_copy`）。
- 未安装的内置任务只在「内置」与「记忆任务市场」页签展示；安装后进入「个人」页签并可被绑定。

## 安装 vs 复制

| 操作 | 工具 | 结果 |
|---|---|---|
| 安装市场任务 | `memory_task_install` | 创建/返回该内置任务的本地安装副本（`installedFrom` 标记来源，幂等） |
| 复制任意任务 | `memory_task_copy` | 创建独立的新本地任务（不继承 `installedFrom`，无幂等关系） |

## 本地任务持久化与团队版持久卷目录

`memory_tasks` 存储域是记忆任务的权威存储（随 DSH `storage-domain` 持久化）。此外，bot-agent 提供一个可选配置 `memoryTasksDir`：一旦配置，每条本地任务（自建与安装副本）还会以 `<taskId>.json` 写入该目录，boot 时把目录里存在但存储域缺少的任务补回。

- **团队版（万相）**：工作区容器的 `$DSH_HOME` 位于持久卷内（默认 `/workspace/.dataops/dsh`，见 `images/workspace/context/dataops_dsh_service.py`），团队 profile 默认把 `plus-bot-agent.config.memoryTasksDir` 设为 `dshHomePath('memory-tasks')`，即 `$DSH_HOME/memory-tasks`；部署方也可把该字段指向与 `customSkillDirs` 同一持久卷目录下的子目录。这样容器重建或 profile 模板替换后，本地安装的记忆任务仍能从持久卷恢复。
- **个人版**：不配置 `memoryTasksDir` 时仅使用 `memory_tasks` 存储域；需要额外落盘备份时自行在配置里给出目录。

写文件失败不会回滚存储域写入，但会在日志告警；boot 读取到损坏的镜像文件会跳过并告警，不会让插件启动失败。删除本地任务会同时删除对应镜像文件。

## 界面入口

「智能体」页签 →「记忆任务」→「记忆任务市场」，卡片显示标题与一句话介绍（`description`），类型与维度/记忆类型信息在卡片悬停提示与编辑器中查看；点击「安装到本地」或在卡片「…」菜单里安装；安装成功后卡片显示「已安装」，切到「个人」页签即可编辑/复制/删除或停用开关。
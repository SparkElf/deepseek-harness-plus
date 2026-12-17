# 记忆任务操作：列表、新建、修改、删除、复制

本参考对应 `memory_task_list`、`memory_task_create`、`memory_task_update`、`memory_task_delete`、`memory_task_copy` 五个模型工具。读到本文件即可解锁 `memory-task` 工具组（工具组由 `memory-task` 技能的 `sections` 绑定到本参考）。

## 数据字段

| 字段 | 含义 |
|---|---|
| `id` | 稳定标识：内置任务 id（`memory-guardian`、`memory-extract`、`proactive-heartbeat`、`proactive-14` 等）或本地任务 `task-<hex>` |
| `name` | 显示名称（非空） |
| `kind` | `perception`（主动感知观察）、`extract`（记忆抽取）、`organize`（整理） |
| `dims` | perception 任务的感知维度 1–9；其他类型为空 |
| `types` | extract/organize 任务的记忆类型（`preference`、`lesson`、`fact`、`episodic`、`sop`）；perception 为空 |
| `prompt` | 任务提示词（非空）；自动化任务把它作为 prompt |
| `trigger` | `daily`/`weekly`（`time` 为 `HH:MM`，weekly 带 `weekday` 1–7）、`interval`（`minutes`）、`event`（`event` 名称） |
| `enabled` | 任务级开关；停用后仍保留绑定，但自动化暂停 |
| `builtin` | `true` 为包内置只读任务；`false` 为本地任务（自建或从市场安装） |
| `installedFrom` | 本地任务的市场来源内置任务 id；自建或复制任务没有该字段 |

## `memory_task_list`

列出记忆任务，支持过滤。默认返回全部（内置在前、本地按创建时间）。

| 参数 | 类型 | 说明 |
|---|---|---|
| `scope` | `'all' \| 'builtin' \| 'local'` | `builtin` 只看内置目录；`local` 只看本地任务（自建与安装副本） |
| `kind` | `'perception' \| 'extract' \| 'organize'` | 按类型过滤 |

输出 `{ count, tasks }`，每个任务带完整字段。

## `memory_task_create`

参数：

- `name`（必填）、`kind`（必填）、`prompt`（必填）；
- `dims`（perception 必填，1–9 的整数数组，至少一个）；
- `types`（extract/organize 必填，五类之一或多个）；
- `triggerKind`（必填）+ 对应字段：`time`（daily/weekly）、`weekday`（weekly）、`minutes`（interval）、`event`（event）；
- `enabled`（可选，默认 `true`）。

校验规则：名称和提示词非空；perception 不能带 types、extract/organize 不能带 dims；触发字段必须完整（daily/weekly 时间为 `HH:MM`，weekly 星期 1–7，interval 分钟为正整数，event 事件名非空）。

示例：新建一个每日 09:15 的主线观察任务：

```json
{
  "name": "每日主线观察",
  "kind": "perception",
  "dims": [1, 5],
  "prompt": "观察今天的主线与情绪负荷，按记忆准则写入本智能体的主动感知命名空间。",
  "triggerKind": "daily",
  "time": "09:15"
}
```

## `memory_task_update`

参数 `id`（必填）加上要修改的字段；**只传要改的字段**，未传的字段保持原值（服务端会把提交字段合并到现有任务后再校验）。`triggerKind` 改动时同时传对应的 `time`/`weekday`/`minutes`/`event`。

- 内置任务更新返回 403：先 `memory_task_install` 安装到本地再改副本，或 `memory_task_copy` 复制后编辑。
- 更新成功后会把新的提示词与触发时间同步到所有绑定该任务的智能体的自动化任务。

## `memory_task_delete`

参数 `id`（必填）。删除本地任务并从所有智能体解绑，同时删除它的派生自动化任务；内置任务不可删除（403）。只想暂停时改用 `memory_task_update` 把 `enabled` 设为 `false`。

## `memory_task_copy`

参数 `id`（必填，内置或本地均可）。复制为新的本地可编辑任务（新 id，`builtin: false`，不继承绑定，不继承 `installedFrom`）。与市场安装的区别：复制用于改出一份新任务；安装用于把某个内置推荐任务登记为本地安装副本（同来源幂等）。

## 与页面/接口的对应

浏览器页面经 `/bot-agent/api` 的 `memory-task-list`、`memory-task-create`、`memory-task-update`、`memory-task-delete`、`memory-task-copy` 调用同一套服务逻辑；模型侧优先用本技能提供的工具。
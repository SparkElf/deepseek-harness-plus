# 记忆任务操作：列表、新建、修改、删除、复制

本参考对应 `memory_task_list`、`memory_task_create`、`memory_task_update`、`memory_task_delete`、`memory_task_copy` 五个模型工具。读到本文件即可解锁 `memory-task` 工具组（工具组由 `memory-task` 技能的 `sections` 绑定到本参考）。

## 数据字段

| 字段 | 含义 |
|---|---|
| `id` | 稳定标识：内置任务 id（`memory-guardian`、`memory-extract`、`proactive-heartbeat`、`proactive-14` 等）或本地任务 `task-<hex>` |
| `name` | 显示名称（非空） |
| `description` | 一句话介绍（可选，最多 200 字）；展示在任务卡片标题下，未填写时卡片回落到提示词第一句 |
| `kind` | `perception`（主动感知观察）、`extract`（记忆抽取）、`organize`（整理） |
| `dims` | perception 任务的感知维度 1–9；其他类型为空 |
| `types` | extract/organize 任务的记忆类型（`preference`、`lesson`、`fact`、`episodic`、`sop`）；perception 为空 |
| `prompt` | 任务指令（非空）；作为绑定智能体的技能式提示词，由主动感知心跳调度执行 |
| `enabled` | 任务级开关；停用后仍保留绑定，但该任务不执行 |
| `builtin` | `true` 为包内置只读任务；`false` 为本地任务（自建或从内置任务安装） |
| `installedFrom` | 本地任务的安装来源内置任务 id；自建或复制任务没有该字段 |

记忆任务**没有 `trigger`（定时频率/触发方式）字段**；如果历史数据或旧调用携带 `trigger`，服务端会在读取/校验时忽略并剥离。

## `memory_task_list`

列出记忆任务，支持过滤。默认返回全部（内置在前、本地按创建时间）。

| 参数 | 类型 | 说明 |
|---|---|---|
| `scope` | `'all' \| 'builtin' \| 'local'` | `builtin` 只看内置目录；`local` 只看本地任务（自建与安装副本） |
| `kind` | `'perception' \| 'extract' \| 'organize'` | 按类型过滤 |

输出 `{ count, tasks }`，每个任务带完整字段（不含 `trigger`）。

## `memory_task_create`

参数：

- `name`（必填）、`kind`（必填）、`prompt`（必填）；
- `description`（可选，一句话介绍，最多 200 字；会去掉首尾空白并把换行折叠为空格）；
- `dims`（perception 必填，1–9 的整数数组，至少一个）；
- `types`（extract/organize 必填，五类之一或多个）；
- `enabled`（可选，默认 `true`）。

校验规则：名称和提示词非空；perception 不能带 types、extract/organize 不能带 dims。不接收触发时间/周期参数。

示例：新建一个主动感知主线观察任务：

```json
{
  "name": "每日主线观察",
  "description": "每天看一眼主线与情绪负荷，写进本智能体的主动感知记忆。",
  "kind": "perception",
  "dims": [1, 5],
  "prompt": "观察今天的主线与情绪负荷，按记忆准则写入本智能体的主动感知命名空间。"
}
```

## `memory_task_update`

参数 `id`（必填）加上要修改的字段；**只传要改的字段**，未传的字段保持原值（服务端会把提交字段合并到现有任务后再校验）。

- 内置任务更新返回 403：先 `memory_task_install` 安装到本地再改副本，或 `memory_task_copy` 复制后编辑。
- `description` 可单独更新；不传时保持原值。
- 修改只更新本地任务记录，不创建、不修改任何调度自动化任务；绑定该任务的智能体在下一次主动感知心跳读取到新指令。

## `memory_task_delete`

参数 `id`（必填）。删除本地任务并从所有智能体解绑，同时清理旧的每任务派生自动化任务（若历史上存在）；内置任务不可删除（403）。只想暂停时改用 `memory_task_update` 把 `enabled` 设为 `false`。

## `memory_task_copy`

参数 `id`（必填，内置或本地均可）。复制为新的本地可编辑任务（新 id，`builtin: false`，复制名称、`description` 与提示词等字段，不继承绑定，不继承 `installedFrom`）。与安装的区别：复制用于改出一份新任务；安装用于把某个内置推荐任务登记为本地安装副本（同来源幂等）。

## 与页面/接口的对应

浏览器页面经 `/bot-agent/api` 的 `memory-task-list`、`memory-task-create`、`memory-task-update`、`memory-task-delete`、`memory-task-copy` 调用同一套服务逻辑；模型侧优先用本技能提供的工具。

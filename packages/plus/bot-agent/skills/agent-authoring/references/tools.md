# 智能体管理模型工具

读取本参考后，`bot-admin` 工具组（`bot_list`、`bot_create`、`bot_update`、`bot_delete`）会在下一步解锁并出现在工具列表中；只加载 SKILL.md 正文不会解锁（`sections` 把 `bot-admin` 工具组绑定到本参考）。这四个工具和 `/bot-agent/api` 的 `list` / `create` / `update` / `delete` 共用同一套操作与校验（`src/bot-crud.ts`）；字段含义见 [fields.md](fields.md)，页面与 HTTP 接口见 [create.md](create.md)。

## 工具一览

- `bot_list()`：列出所有智能体的完整记录（包括带 `hidden: true` 的隐藏智能体），内置在前、其余按创建时间从早到晚。返回 `{ count, bots }`，每条含 `id`、`name`、`avatar`、`preset`、`selfProfile`、`summary`、`kbScope`、`skillPolicy`、`toolPolicy`、`memoryPolicy`、`builtin`、`hidden`、`createdAt`（模板来源另有 `templateId`）。修改或删除前先用它读出原记录。
- `bot_create(name, avatar?, summary?, preset?, selfProfile?, kbScope?, skillPolicy?, toolPolicy?, templateId?, memoryPolicy?)`：新建自定义智能体，自动生成 `bot-` 加 12 位十六进制的编号；同时注册同编号预设，并为可见智能体补建记忆策略自动化。返回 `{ bot }` 完整记录。
- `bot_update(id, name, avatar, summary?, preset?, selfProfile?, kbScope?, skillPolicy?, toolPolicy?, templateId?, memoryPolicy?)`：整份更新可编辑字段，与 HTTP `update` 同样保留 `id`、`createdAt`、`builtin`、`hidden`，并刷新预设、同步记忆策略自动化。返回 `{ bot }`。
- `bot_delete(id)`：删除自定义智能体并注销它的预设、暂停它的自动化；内置智能体（如 `bot-super`）被拒绝；已有会话与记忆目录保留。返回 `{ ok, id }`。

## 参数与校验

- `name`：非空字符串，必填；`bot_update` 也必须回传当前名字。
- `avatar`：头像目录的键（如 `super`、`spark`、`orbit`、`leaf`、`wave`、`prism` 等），`create` 省略时用默认头像 `super`；`bot_update` 必须回传当前头像（或要换成的新键）。不是图片地址。
- `preset`：`{ identity, duties, workStyle, replyStyle }`，省略的段按空字符串处理。
- `selfProfile`：`{ address, replyStyle, verbosity, taboos, habits, notes }`；提交时是整份对象，省略的栏位按空字符串处理。
- `summary`：一句话简介，用于卡片、`@` 候选和未命名派单的路由匹配。
- `kbScope`：`{ mode: 'all' | 'include' | 'exclude', paths: string[] }`；省略按 `{ mode: 'all', paths: [] }`。
- `skillPolicy` / `toolPolicy`：`{ mode: 'all' | 'allow' | 'deny', list: string[] }`；省略按 `{ mode: 'all', list: [] }`。
- `memoryPolicy`：`{ proactive: boolean, taskIds: string[] }`；`create` 省略时用默认策略（`proactive: true` 与内置默认任务集），`update` 省略时保留原值。
- `templateId`：可选，仅记录来源模板 id。

**更新的整份语义**：与 HTTP `update` 接口相同，`bot_update` 只在 `summary`、`selfProfile`、`memoryPolicy` 省略时保留原值；`preset`、`kbScope`、`skillPolicy`、`toolPolicy` 省略会回落到默认值（人设清空、权限变回全部允许），`templateId` 省略即清除。因此更新前先 `bot_list`，把要保留的字段整份传回。`name` 或 `avatar` 缺失/为空、未知 `id` 返回错误；删除内置智能体会被拒绝（`the built-in assistant cannot be deleted`）。

## 生效范围

- 新建、修改或删除只对之后新建的会话生效；已经打开的会话保持创建时的配置、预设和工具范围。
- 内置智能体可以改配置，不能删除；隐藏的 `bot-proactive-resident` 也会出现在 `bot_list` 里并带 `hidden: true`。
- 删除智能体不会删除已有的会话、记忆目录或记忆任务；需要清理时另行处理。
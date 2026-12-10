# Agent Note: Proactive resident wears the super assistant avatar via a hidden resident bot preset

Status: implemented

[English](2026-12-10-proactive-resident-super-avatar.md) | 中文

## 问题

proactive resident 会话（「超级助手后台」）已置顶、命名、入组，但侧栏行无头像，而超级助手会话显示 `super` 标记。用户要后台 resident 读起来是同一个助手。侧栏头像不是插件可直接设置的展示属性：bot-agent 的 `SessionRowAvatar` 渲染 `bots.find(b => b.id === session.agentPreset).avatar`，头像纯由会话 agent preset 派生。把 resident 绑到内置 `bot-super` preset 能给头像，但也会注入该 bot 的记忆优先 persona，其职责指示 `memory_record` 写记忆——与 resident「绝不写记忆」（记忆处理投递守护会话）的铁律直接冲突。

## 决策

bot-agent 增播第二个内置 bot `bot-proactive-resident`（`RESIDENT_BOT_ID`），标 `builtin` 与 `hidden`，avatar=`super`（与超级助手同一目录键），persona 为后台执行体、强化不写记忆铁律而非携带学习职责。新增 `hidden` bot 字段（schema 默认 `false`、`BotWire.hidden`）使此类 bot 不进管理列表（`BotPanel` 过滤 `!bot.hidden`），而共享 bot store 保留它们供头像位解析；隐藏内置 bot 永不可删、与超级助手一样排除于任务→bot 路由。

proactive 插件的 `dressSession` 经 `agentPresets.select` 把 resident 会话 preset 绑到 `RESIDENT_PRESET`（`'bot-proactive-resident'`，稳定协议 id，以字面量保存使插件无需运行时依赖 bot-agent）。仅当会话仍跑部署默认 preset（`presetForSession` 返回 null 或 `composedPreset`）时绑定；用户选过的 preset 受尊重、永不覆盖——与钉住标题同原则。绑定尽力而为：失败（preset 尚未注册）只 warn，绝不阻塞命名/入组/置顶。头像随后经既有 preset→bot.avatar 链自动渲染；无客户端头像代码改动。

## 曾考虑的替代方案

- **直接绑 `bot-super`。** 否决：给头像但注入写记忆 persona，危及 resident 不写记忆铁律；当前机制下头像与 preset persona 不可分离。
- **头像位读 session-meta 头像覆盖。** 否决：`SessionHeaderMeta` 无头像字段、头像位只读 `agentPreset`；新增持久 session-avatar 事件/投影加头像位覆盖是远大于本跟进的新基座能力，而 preset 链已能表达该绑定。
- **可见的自定义 resident bot。** 否决：会 clutter Agents 管理页与路由；`hidden` 内置既保绑定又无用户管理实体。

## 后果

resident 行戴与超级助手同款 `super` 头像，置顶入组，读起来是一个助手。resident 跑强化而非冲突不写记忆铁律的后台 persona。用户若手动为 resident 选其他 preset 则保留（绑定跳过非默认 preset）。隐藏 resident bot 播一次、配置后保留；永不出现在管理列表或路由。额外播种暴露的 boot preset 注册竞态在 bot-agent 测试 harness 修复（现等待 prefix 路由）。

## 测试

Focused：bot-agent routes.spec 播种 resident bot（hidden/builtin/avatar super/不写记忆 persona/不可删/preset 已注册），bot-panel.client.spec 管理列表隐藏 hidden bot；proactive plugin.spec 默认时绑 resident preset、跳过用户选过与已绑 preset、select 失败 warn 不阻塞。两包套件全绿（313 测试）。隔离 :3091 验收断言四件——头像（`data-bot-avatar="super"`）/置顶/命名/入组——boot 与重启后。

## 相关

- [Proactive resident 会话身份](../bug-fix/2026-12-10-proactive-resident-session-identity.zh.md)——本跟进扩展其 `dressSession` 的按 id 复用 resident 布线。
- [Bot super 置顶会话](2026-12-06-bot-super-pinned-session.zh.md)——本跟进遵循的 preset→头像绑定链。

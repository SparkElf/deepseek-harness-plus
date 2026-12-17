---
name: agent-authoring
summary: 智能体（bot）的创建、字段含义、会话绑定与记忆隔离说明
description: "创建、修改、查看或排查 DSH 智能体（bot）时使用。用户说「新建智能体」「做一个智能体」「改智能体的名字、头像、人设、职责、回复风格」「配置智能体能用哪些工具和技能、能看哪些知识库」「智能体记忆怎么隔离」「给智能体配记忆守护任务」「智能体怎么绑定会话」「@某个智能体派活」，或者要用模型工具列出、新建、修改、删除智能体（bot_list / bot_create / bot_update / bot_delete，先读 references/tools.md 解锁 bot-admin 工具组），或者要更新智能体的自身画像（称呼、回复风格、详略、禁忌、习惯、备注、bot_self_profile_update）时，先读本技能，再按任务读对应参考。English triggers: create, edit, configure or inspect a DSH agent/bot, bot fields, bot preset, bot memory isolation, memory-access.json, memory guardian task, bot-admin tools. 不触发：编写 DSH 技能本身（那是 skill-authoring）；普通聊天或只讨论产品需求。"
sections:
  - ref: references/tools.md
    tools: [bot-admin]
---

# 智能体生成（Agent Authoring）

在 DSH 里，一个「智能体」（也叫 bot）是一条可配置的助手记录：有名字、头像、人设文字、自身画像、简介，以及能用哪些工具、技能和知识库的范围。每个智能体同时会注册一个编号相同的会话预设（preset，决定会话用哪套提示词和工具的配置模板）；新建会话时会把智能体的编号直接写进会话头部的 `agentId` 字段，从而绑定到这个智能体。

这份技能只讲智能体本身怎么配、怎么用、记忆怎么分开。细节按当前任务读对应参考，不要一次全读。

## 什么时候用

- 要新建、修改或删除智能体，或者换头像、改人设；
- 要弄清某个字段是什么意思、改了以后对会话有什么影响；
- 要把会话绑定到某个智能体，或排查「会话怎么没用上这个智能体」；
- 要理解或配置每个智能体的记忆目录、跨智能体记忆授权、记忆守护自动化任务。
- 要用模型工具（`bot_list` / `bot_create` / `bot_update` / `bot_delete`）列出、新建、修改或删除智能体。

## 按任务选参考

| 你的任务 | 读哪份参考 | 会得到什么 |
|---|---|---|
| 新建、修改、删除智能体；页面怎么点；接口怎么调；会话和派单怎么绑定智能体 | [references/create.md](references/create.md) | 页面步骤、`/bot-agent/api` 各接口、绑定方式和常见坑 |
| 用模型工具（`bot_list` / `bot_create` / `bot_update` / `bot_delete`）列出、新建、修改、删除智能体 | [references/tools.md](references/tools.md) | 工具参数、返回、校验规则，以及 `bot-admin` 工具组的技能解锁方式 |
| 查每个字段什么意思、改了影响什么：人设四段、自身画像、简介、知识库范围、工具与技能权限、内置智能体 | [references/fields.md](references/fields.md) | 全部字段的逐项说明与生效范围 |
| 每个智能体的记忆存在哪、怎么互相授权访问、记忆守护自动化任务怎么配 | [references/memory.md](references/memory.md) | 记忆目录路径、`memory-access.json` 写法、守护任务说明 |

加载参考用 `skill` 工具的 `ref` 参数，例如 `skill({ name: "agent-authoring", ref: "references/fields.md" })`；运行环境里的 `skill` 工具没有 `ref` 参数时，直接读取对应文件。

`bot-admin` 工具组默认隐藏：只加载本技能正文不会解锁，读到 [references/tools.md](references/tools.md) 后 `bot_list` / `bot_create` / `bot_update` / `bot_delete` 才会出现在工具列表里。

## 必须遵守的规则

- **改动只对新会话生效**：保存后人设、自身画像、工具/技能/知识库范围都不是热更新；已经打开的会话保持创建时的配置，新建会话才用新配置。
- **内置智能体不能删**：内置的「超级助手」（编号 `bot-super`）和一个隐藏的「超级助手后台」（编号 `bot-proactive-resident`）都不能删除；超级助手可以改配置，隐藏的那个不出现在管理页面里。
- **绑定看会话头部的 `agentId`**：会话通过头部字段 `agentId` 直接记录所属智能体的编号，不靠从预设编号反推（旧会话没有这个字段时才回落到组成的预设）。智能体编号同时也是它的预设编号。记忆、权限检查、自身画像工具、头像都读这个字段。
- **记忆默认各用各的**：每个智能体的记忆存在自己的目录里；要读写别的智能体的记忆，必须在自己的记忆目录旁写 `memory-access.json` 明确授权。
- **更新接口要传全量可编辑字段**：更新智能体时，省略 `preset`、`kbScope`、`skillPolicy`、`toolPolicy` 会回落到默认值（权限变成全部允许），所以先读出原记录，再把要保留的字段整份传回。
- **模型管理工具按技能解锁**：`bot_list`、`bot_create`、`bot_update`、`bot_delete` 注册在 `bot-admin` 工具组，默认隐藏，读取 [references/tools.md](references/tools.md) 后解锁；它们与 HTTP 接口共用同一套校验和副作用（新建/修改会刷新预设并清理旧的记忆任务派生自动化，删除会注销预设并暂停旧记忆任务自动化），内置智能体不能删除。自身画像读写 `bot_self_profile_get` / `bot_self_profile_update` 是另一组工具，在智能体会话里默认可见，也受该智能体的工具范围限制。
- **自身画像和记忆别混在一起**：自身画像是智能体记录里的六个固定栏位（称呼、回复风格、详略、禁忌、习惯、备注），靠自身画像工具或页面编辑；记忆是每个智能体目录下的文件，靠记忆工具和记忆守护会话维护。两者互相配合但不是同一份数据，详见 [references/fields.md](references/fields.md) 与 [references/memory.md](references/memory.md)。

## 相关技能

- `skill-authoring`：写或改 DSH 技能本身时用。
- `memory`：记忆守护会话的整理准则与操作手册；记忆守护任务的默认提示词会让会话先读它。

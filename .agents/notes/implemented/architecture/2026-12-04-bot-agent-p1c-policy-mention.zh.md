# Agent Note: Bot 策略在会话创建时生效，`@bot` 显式派单

Status: implemented

[English](2026-12-04-bot-agent-p1c-policy-mention.md) | 中文

## Problem

P0（[bot 是 storage-domain 实体](2026-12-03-bot-agent-management.zh.md)）存储 bot 的 `kbScope`、`skillPolicy`、`toolPolicy` 但不生效：运行某 bot preset 的会话仍看到基础组成的完整工具、技能与知识面。也没有显式把消息交给所选 bot 的途径——检索摘要路由只应答未指名的派单，且从不提议超级助手。

## Decision

**策略复用 harness 现有的作用域 seam，在 agent 创建时施加。** `policy.ts` 监听 `agent/created`，读取 agent 组成的 preset、查得该 bot，并在 agent 自身作用域上施加：`toolPolicy` 遮蔽用 `tools.restrict`，`kbScope` path 检查用 `tools.guard`。两个注册都由 agent 的 context 拥有、随其释放而 lifted，因此运行中的会话保留其组成时的策略，仅编辑后创建的会话采用新策略。`deny` 直接透传（registry 接受尚无人提供的名字）；`allow` 与现存继承工具集求交，空结果遮蔽所有继承工具——这是白名单的 fail-closed 读法。遮蔽在创建时施加一次；之后注册的工具不会被回溯准入。

**`skillPolicy` 组合进 `tool-skill` 行。** `buildBotPreset` 对 `deny` 设 `excludedSkills`、对 `allow` 设 `includedSkills`。`includedSkills` 是 `dsh-tool-skill` 的新字段，与 `excludedSkills` 对称：缺省准入全部，设置后（即便为空）仅准入其名字，在目录、按名加载与用户 `/name` 调用三处一致过滤。Schemastery 会把缺省数组物化为 `[]`，故该字段显式默认 `undefined`，以区分「无 allow 名单」与「一个都不准入」。

**`kbScope` 仅守卫显式知识 path。** guard 拒绝 view-relative path 落在 include/exclude 前缀之外的 `kb_file_write`/`move`/`delete`/`mkdir`/`extract`，并在收窄范围下拒绝全树 extract。基于查询的读取（`kb_search`、`kb_chunk_get`、`kb_outline`）此处无 path 可收窄；命中级过滤与 scope 别名归一化需要 knowledge-base 插件提供一个按 agent 的 scope 消费点，那是独立的跨包任务。

**`@bot` 是基于 claim 的 trigger source。** `client/mention.ts` 在共享 bot store（含内置）上注册一个 `@` source。选中或输入 `@名字` 行会 claim 该 token；claim 的 submit 经 host `dispatch` 路由在当前会话内派一个运行该 bot preset 的子代理（[会话内派单](2026-12-05-bot-mention-in-session-dispatch.zh.md) 取代了最初的新会话跳转）。claim token 携带显示名，输入机的 `argsAfter` 将其剥离，故含空格的名字也能派单；enter 匹配优先最长名字，前缀不会抢走更长匹配。附件被拒绝，沿用 command 信封策略。

## Consequences

**收窄的 bot 既不泄漏被拒工具，也不泄漏范围外的知识文件 path。** 被拒工具从模型面消失，执行以 `UNKNOWN_TOOL` 失败；限制按 agent 施加，其它 preset 与内置保留完整面。real-composition 测试经执行器断言不可见与不可调两者。

**知识范围按设计是部分的。** 显式 path 的知识文件操作被 enforcement；知识检索命中在 knowledge-base 插件获得按 agent 的 scope seam 之前不做 path 过滤。该边界记录在包 README，而非用一套并行授权机制掩盖。

**超级助手可被派单但仍不可被路由。** `@bot` 像任何 bot 一样提供内置；检索摘要路由继续排除它。

## Alternatives considered

**在 preset 组成里新增一个每 bot 策略插件行。** 否决：preset mount 从基础解析基解析行，而该基不携带 `@sparkelf/dsh-bot-agent`；且同作用域的限制无法遮蔽 preset 自身的工具注册。在创建时于 agent 作用域施加现有 seam 避开这两个问题，并与 host 侧按 agent 工具可见性的先例一致。

**在 preset 构建时计算技能 allow 名单的补集。** 否决：技能全集对 cwd 敏感且被 watch，静态补集是错的；过滤应属于目录解析处，即 `tool-skill`。

**在 bot-agent 里重实现知识 path 授权。** 否决：path 授权与 scope 别名语义属于 knowledge-base 插件；对显式 path 的 guard 复用现有执行 seam，不重复该权威。

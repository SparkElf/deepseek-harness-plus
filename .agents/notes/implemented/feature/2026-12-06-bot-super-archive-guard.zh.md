# Agent Note: The super assistant's dedicated session is archive-protected and reinitializable

Status: implemented

[English](2026-12-06-bot-super-archive-guard.md) | 中文

## Problem

内置超级助手的专属置顶会话（见[置顶会话笔记](2026-12-06-bot-super-pinned-session.zh.md)）此前可以像任何会话一样被归档，且 boot 尊重该归档：不置顶、不重建。一次误归档因此让部署失去常驻助手，直到用户察觉并手动恢复；归档入口也没有任何提示表明这个会话特殊。产品要求误归档响亮地失败并给出恢复路径：弹窗说明保护并询问是否重新初始化——归档当前会话并创建一个新的问候会话——而已归档或已死亡的标记会话在 boot 时自愈。

## Decision

**Workspace 注册表中的通用归档准入接缝。**`workspace/session-archive-admission`（waterfall）在存在性检查之后、活动询问之前被派发：`archiveSession` 询问一次，`archiveAllSessions` 对每个候选各询问一次。监听方的拒绝原样传播且不写入任何内容；`stopActivity` 不能绕过它。注册表保持业务无关：它拥有问题，不拥有答案。

**bot-agent 仅对内置标记回答该接缝。**守护监听器把被询问的 id 与 `agents` 域 global 标记比对，命中则抛出 `RemoteError('super-session/archive-protected', …, {sessionId})`，消息面向模型、指明重新初始化路径；用户面文案由弹窗的 locale 字典拥有。错误码声明在共享 `api.ts` 的词表合并中，宿主抛出与客户端收窄编译自同一合同。自建 bot 的会话永不是标记，可自由归档。

**重新初始化是唯一被许可的归档。**`super-reinit` 路由与 boot setup 跑在同一条顺序尾链上（标记的唯一写者）；一个闭包旗标向守护放行它自己的 `archiveSession(marker, {stopActivity: true})`。`reinitSuperSession` 在标记会话已不存在时跳过归档，然后执行普通 setup：经 schedule `new_once` 载体创建、问候一次、写标记、删任务、置顶。

**boot 自愈已归档的标记。**`setupSuperSession` 把已归档的标记会话视为缺席并以全新问候重建，取代旧的归档尊重规则；置顶维护分支现在要求标记未归档。这覆盖崩溃的重新初始化，以及保护存在之前已被归档的部署。

**客户端把拒绝变成弹窗。**共享归档动作对运行中工作以外的每种拒绝发出 `workspace/archive-rejected`（sessionId, reason）——单会话与整工作区皆然；bot-agent 浏览器半收窄保护码并打开带「重新初始化 / 取消」的 `shell.overlay` 模态。重新初始化调用路由并打开新会话；workspace 与 session 的 follow feed 刷新侧栏。运行中工作确认不变：准入询问先于活动询问，因此忙碌的受保护会话弹出保护弹窗，而非停止并归档弹窗。

## Alternatives considered

**经 `workspace/session-activity` 报告保护。**否决：`stopActivity: true` 完全跳过活动询问，保护将可被绕过，且拒绝会携带活跃会话码而非客户端可分支的独立码。

**在注册表或 workspace-controller 中硬编码标记检查。**否决：超级助手是 bot-agent 的业务规则；base 包不得 import plus 包或知晓其标记。接缝把决定留在做出它的操作中，规则留在其所属包。

**先重置标记再强制归档，而非绕过旗标。**否决：重置与归档之间崩溃会留下未归档且失去追踪的旧会话。旗标恰好放行重新初始化自己的归档，标记只在新会话持久化后移动。

**保留归档尊重、仅提供恢复。**否决：产品决定是专属会话常驻；已归档的标记是待自愈的残留，而非应尊重的用户选择。重新初始化仍是替换会话的显式用户路径。

## Consequences

**误归档是可恢复的无操作。**不写入任何内容；弹窗指明保护并提供被许可的替换。旧会话以归档形态保留，可从归档筛选中恢复。

**每个化身一次问候。**重新初始化与自愈向新会话投递全新问候；标记的 `greetedAt` 随之移动。存活标记的重启仍绝不问候。

**准入接缝是新的公开事件。**任何插件都可拒绝归档；拒绝以监听方自己的错误传播，因此调用方在远端的监听器必须抛出具备 wire 意义的失败（`RemoteError`）才能让错误码穿过网关。

## Testing

`workspace.spec.ts` 钉住接缝（拒绝原样传播且不写入、`stopActivity` 亦然；准入在存在性检查之后；幂等重复跳过询问；整工作区拒绝不写入）。`super-session.spec.ts` 钉住经注册表路径的守护码与 details、自建 bot 边界、reinit 路由（强制归档被放行、新会话问候/置顶/标记、第二次问候投递、新标记受保护）、已归档标记自愈，以及结构化 host 上的纯 reinit 规则。`super-archive-dialog.client.spec.tsx` 钉住弹窗（无请求时为空、文案与按钮、取消即结算、成功即结算、失败保持打开并显示警报）。`apply.client.spec.ts` 钉住单会话与整工作区拒绝的客户端接缝发出，及其对运行中工作的沉默。
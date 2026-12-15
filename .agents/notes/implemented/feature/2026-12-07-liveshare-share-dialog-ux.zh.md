# Agent Note: LiveShare share dialog — searchable member selection and inline relay save

Status: implemented

[English](2026-12-07-liveshare-share-dialog-ux.md) | 中文

## Problem

所有者分享弹窗把成员邀请呈现为一个没有搜索的平铺复选框列表；成员目录不可用或为空的部署——没有组织后端的个人版 Liveshare 服务端——则完全没有选择受邀者的入口。Relay 地址步骤用祈使句「请先保存分享服务地址」拦住整个流程，而输入框本身没有可见的保存操作，所有者读到的是一条无从下手的阻断指令。用户报障称这个面板令人困惑、无法使用。

## Decision

`ShareMemberPicker`（packages/experimental/liveshare/src/client/ShareMemberPicker.tsx）是对 `liveshareShares/members` 返回的目录的可搜索多选。匹配经 `TextSearchIndex` 遵循[客户端搜索规则](../../../../packages/client/AGENTS.md#search-and-filter)：显示名、用户名与部门按模糊匹配，不透明的主体 id 按连续子串匹配。已选成员以可移除的标签保留，选择跨搜索不丢失。目录读取失败或回答为空时，选择器改为手动输入：输入成员主体后回车添加为标签，重复与空白忽略。目录读取进行中显示共享的 skeleton 脉冲。邀请状态仍由 `ShareInvitePanel` 承载，其待邀请/已接纳/已结束状态改用语义色。

目录读取随生效地址变化重读：Relay 按地址解析成员，因此所有者首次保存地址前被拒绝的目录在保存后立即变为可搜索，无需重开弹窗。

Relay 地址输入框在草稿未保存时携带行内「保存地址」操作；离开输入框与按回车保持保存。保存后立即探测刚生效的地址，连通性、登录与权限步骤无需再点一次即可推进。阻断句替换为中性行内事实「尚未设置分享服务地址」/ "No share service address is set"（`dialog.addressHint`）。地址仍是所有者保存的状态而非配置：插件不内置任何部署 URL。

权限分组渲染为细线卡片；档位与分叉的长说明折叠进 `details` 披露，PTC 沙箱警告保持可见。按钮层级为一个 primary 创建操作、outline 保存/复制操作与 ghost 行操作。所有新增文案在 `locales.ts` 的八个字典中 locale-owned。

## Alternatives considered

**为个人版硬编码 VPS relay 默认地址** — host Config 明确把 Relay 地址排除在配置之外，仓库规则禁止插件硬编码部署 tunable。部署特定的预填属于 profile 或 owner-state 种子，不属于客户端组合包；行内保存操作在不发明默认值的前提下消除了死路。

**对成员列表手写子串过滤** — 客户端搜索规则拥有内存列表上的用户搜索，`TextSearchIndex` 已实现其匹配与排序；第二个匹配器会与其余所有搜索框分叉。

**地址保存后自动创建分享** — 发布仍要求已验证身份与有序的连通性/权限检查；自动创建会在所有者尚未落定的身份下发布。保存只解锁流程，不完成流程。

**把祈使句保留为 alert** — 它说的是指令而非页面状态，且没有可见保存控件时所有者无从行动。中性状态行加行内操作陈述同一事实而不阻断。

## Consequences

个人版部署无需组织后端即可按主体邀请成员，团队版部署可以搜索大目录而不必滚动它。Plus patchSet 条目 `liveshare-share-ui` 现在还携带 `@deepseek-ai/dsh-util-text-search` devDependency、其 tsconfig 引用，以及描述成员选择的 README 分歧；`experimental-liveshare-plus` 承载 specs。

`share-relay-field.client.spec.tsx` 中为已撤销的账号行 UI（"Sign in" 按钮、头像行、分叉 switch role）编写的过时断言，作为本次改动的一部分修复到当前的上下文验证表面；它们在此之前于基线上即为红。`product-dialog-acceptance.client.spec.tsx` 保留其既有基线失败不变：改动前后失败集合完全一致。新增覆盖在 `share-member-picker.client.spec.tsx`（搜索、标签、手动输入、加载、禁用）与 relay-field 行内保存用例。

## Related

[LiveShare 协议与所有者表面](../../archived/feature/2026-09-13-liveshare-protocol-and-owner-surfaces.md)记录官方发布面的决定：官方弹窗只创建组织链接分享。本笔记的 UX 决定属于 Plus patchSet 对官方客户端的补丁分歧（`liveshare-share-ui`），不改变官方 base 的行为或该笔记的协议决定。

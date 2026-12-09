# Agent Note：基于注册声明的会话工具披露

Status: implemented

[English](2026-12-10-tool-disclosure.md) | 中文

## 问题

每个已注册工具的 schema 都会进入每个会话的模型请求，无论该会话是否使用这项能力。大型插件目录因此为多数会话从未调用的工具支付固定的每会话 token 成本，且成本随能力增加而增长。

可见性是按会话的关注点，而注册是部署级的。现成的 `ctx.tools.restrict()` 掩码是作用域化且可释放的，但没有任何机制决定新会话应当看到哪些工具；把按插件定制的过滤表放进核心，会让注册表耦合每个消费方的工具名。

技能加载是天然的需求信号：加载某技能的会话即将使用该技能教授的工具。因此加载器的持久记录必须驱动可见性，包括跨恢复（resume）的场景，且不在会话日志之外引入第二事实来源。

## 决定

注册自行声明可见性。`ToolDefinition` 携带可选的 `group` 键与可选的 `disclosure: { default: 'visible' | 'hidden', unlockBy? }` 声明；`unlockBy` 条目形如 `skill:<name>` 或 `ref:<skill>:<refPath>`。注册时校验声明，schema 投影绝不包含这两个字段。未声明的工具在每个会话中保持可见。

`ctx.tools` 内部的披露协调器读取各作用域在限制之前提供的声明。在 `agent/created` 时，它在 agent 自身作用域上安装一个 `restrict({ deny })` 掩码，指名该会话尚未解锁的全部声明隐藏工具。掩码是普通的 scope effect：agent 销毁时随作用域释放；共享同一插件实例的多个会话绝不共享掩码。

解锁事实是持久会话记录，由 `dsh-skill` 声明、`dsh-tool-skill` 追加：每次成功加载（加载器工具或用户显式手势）追加 `skill/invocation { name, via }`，每次通过加载器 `ref` 参数成功读取 reference 追加 `skill/reference-read { name, ref }`。协调器活体观察追加馈送，并在创建时重放会话历史，因此恢复的会话保持其记录赢得的可见性。记录为 `skill-invocation` 消息 source 的旧版用户显式调用按技能解锁重放。

技能 frontmatter 的 `sections` 声明（`SkillSection[]`，由 filesystem 提供方校验后并入 `metadata.sections`）把组绑定到 reference。出现在该技能任一条目中的组是 ref 绑定的：加载技能不解锁它，读取绑定的 reference 才解锁，匹配的 `ref:` 解锁键同样解锁。不可读的技能定义不贡献 sections，让其组保持整技能解锁。

加载器的 `ref` 参数是 reference 读取入口：技能内相对路径，在技能的 directory resource base 内解析；符号链接解析后越出 base、base 不是目录、或技能位于非本地工具环境时拒绝。通过通用文件工具读取 reference 文件不记录解锁。

可选服务 `toolDisclosureExemptions` 指名哪些会话的 agent 保持全部已声明工具可见。拥有插件自建会话的插件在创建这些会话之前提供它；协调器在创建时查询一次。

披露是 token 经济层，不是安全边界。执行策略、guard 与审批不变；硬调被遮工具以 `UNKNOWN_TOOL` 失败；协调器的任何失败——豁免查询、声明读取、sections 读取或掩码安装——都让受影响会话保持不遮。

## 曾考虑的替代方案

patch 内部的集中映射表可以在不改消费方的情况下治理工具，但核心会认识每个插件的工具名，每个新插件都要改表。注册时声明让映射随工具走，任何插件无需改核心即可接入。

agent 作用域的 MCP 连接加服务端动态工具子集，把目录搬到跨进程边界：守护写权限、凭据与个人 scope 需要新桥，每个会话还要支付连接与服务端状态。进程内掩码复用现成的作用域限制与现成的技能记录。

tool-search 元工具把每个 schema 推迟到模型查询的索引之后。它为每项能力增加一个协议对象与一次发现跳转，而技能加载已经提供了本设计消费的需求信号。

## 后果

会话的首个请求只携带每个接入插件的声明可见 schema；隐藏组在需要它的技能加载或 reference 读取时到达，下一次装配经 `tools/change` 反映变化。注册、引入与技能目录变化会重算每个被跟踪 agent 的掩码；相等的 deny 集保持当前限制，因此重算不会振荡。

会话日志仍是可见性的权威：解锁记录是普通的按读必需会话事件，不认识它们的构建会拒绝日志，而不是静默重建出不同的工具集。在记录出现之前持久化的会话会重放其用户显式调用；旧日志中仅通过加载器工具加载的技能，在模型重新加载时再次解锁。

reference 加载仅限宿主本地。从非本地工具环境提供的技能拒绝 `ref` 加载，其 reference 文件仍可通过该环境的文件工具读取，但没有解锁记录。

## 测试

`packages/core/tools/tests/disclosure.spec.ts` 覆盖默认遮蔽视图、技能与 reference 解锁、sections 覆盖与仅 sections 绑定、豁免与豁免失败、硬调 `UNKNOWN_TOOL`、销毁时的作用域释放、多会话隔离、历史重放（记录与旧版 source）、晚注册重算、声明校验、sections 不可读回退。`dsh-tool-skill` 测试覆盖两条加载记录、`ref` 参数的成功与拒绝路径、符号链接围束；`dsh-skill-filesystem` 测试覆盖 sections 解析与非法声明回退。
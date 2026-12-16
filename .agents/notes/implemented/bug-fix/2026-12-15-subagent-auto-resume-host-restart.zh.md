# Agent Note：Host 重启后被中断的 subagent 会话自动续跑

Status: implemented

[English](2026-12-15-subagent-auto-resume-host-restart.md) | 中文

## 问题

`session-auto-resume` 在事件观察者里主动忽略 subagent 会话，官方 README 给出的理由是由父 Agent 决定是否重新委派。Host 在回合中途重启时，普通父会话自动续跑了，但被委派的 subagent 会话停在中断状态，没有任何继续请求；Plus 默认 profile（`policy: resume`、`unsettledPolicy: resume`）同样不会续跑它们。只删观察者的跳过逻辑不够：`sessionController.resolveAgent()` 以 `session/agent-busy` 拒绝 subagent 会话，因为其生命周期归 subagent 路由所有，普通恢复路径无法恢复它们。

## 决策

在 `session-auto-resume` 中为 subagent 会话的标记增加可选的 `subagent: true` 字段；没有该字段的旧标记仍按普通会话处理。恢复时，带 subagent 标记的会话走专门路径：通过 `sessionQuery` 读取会话日志，沿用同一 `wasInterrupted()` 判定，沿 `parentSession` 找到普通根会话并通过 `sessionController.resolveAgent()` 加载它但不发送额外消息，然后通过新增的 Host 方法 `ctx.subagents.deliverPrompt()`（包装已有 `SubagentManager.deliverPrompt()`）投递继续消息。subagent 仍按原有规则把结束通知和收尾消息送到仍存活的直接父会话；父会话自身回合也被中断时仍由原启动队列各续跑一次。继续提示词最后一句改为告知父代理：运行中的子代理会自动继续并回传结果，请先查状态、不要立即重复委派。

新补丁 `residual-packages-experimental-session-auto-resume.patch` 是 `packages/experimental/session-auto-resume` 的整包官方到主仓 delta。subagent 侧的方法、README 和测试改动吸收进现有单一所有者的 `subagent-plus.patch`；生成的 API 目录改动吸收进现有 `residual-packages-extensions-cordis-host-runner.patch`。两个重生补丁都对纯官方 `dsh-v0.3.0-rc.2` 通过 `git apply --check`，按声明序重放全部 202 个补丁的 `--3way` 结果逐字节复现改动后的包。

## 备选方案

**只删 `origin === 'subagent'` 跳过并沿用普通恢复路径调用 `resolveAgent()`。** 拒绝：`ApiSessionAgentController` 故意以 `session/agent-busy` 拒绝 subagent 会话；绕过 subagent 路由还会丢失 descriptor 恢复、树根归属和结束通知投递。

**用 `sendMessage(root, childId, ...)` 投递继续消息。** 拒绝：该路径会把提示词归因为根 Agent（`agent-message`）并置位 `omitClosingText`，导致结束通知吞掉子代理的收尾答复。

**在现有 `subagent-plus.patch` 之外新增一个独立 subagent 补丁条目。** 拒绝：两者都会修改 `README.i18n.yaml`、`README.md`、`README.zh.md` 和 `src/index.ts`，独立条目的纯官方 delta 无法在现有条目之后零 fuzz 重放；更新现有的单一所有者补丁符合 2026-12-14 的补丁所有权规则。

## 影响

- 被标记的 subagent 会话按启动策略只续跑一次；自身回合被中断的父会话仍各收到一次继续请求；最新回合未中断的 subagent 会被忘记且不发送消息。
- subagent 结果仍送到仍存活的直接父会话。嵌套 subagent 的直接父会话若是未恢复的空闲 subagent 会话，其结束通知会被丢弃，与现有 subagent 结果投递规则一致，并写入包 README 的限制说明。
- 标记 schema 的新增向后兼容，旧标记按普通会话加载。模型可见的继续文案发生变化，因此双语 README、无密钥 Web 快照和相关单测同步修改。
- 本次不改 Host 重启或运行中的部署；发布新 Plus 版本和切换 profile 属于后续发布步骤。

## 测试

`packages/experimental/session-auto-resume/tests/service.host.spec.ts` 覆盖 subagent 标记、经 subagent 路由的重启续跑、只加载空闲父会话而不发继续消息、未中断 subagent 被忘记、待决定 subagent 的用户确认续跑、旧标记兼容以及固定的继续提示词；`packages/subagent/subagent/tests/control.spec.ts` 覆盖新增的 Host 投递方法。受影响的 unit tier 在运行用例前构建宿主原生 system addon，使全新 CI 检出也能运行依赖持久化的用例；两个 continuation 模型选择测试先等待 Plus 的父模型跟随传播完成，再断言最新选择。focused 单测、两个改动包的 tsrs typecheck、`verify:plus-governance` 与包依赖校验均通过。完整证据记录在 `/root/.dsh/evidence/subagent-auto-resume/`。

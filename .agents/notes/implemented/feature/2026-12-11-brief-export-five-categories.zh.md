# Agent Note: 精简会话导出保留协调、计划与定时任务类别

Status: implemented

[English](2026-12-11-brief-export-five-categories.md) | 中文

## Problem

精简导出模式（[#811 弹窗](2026-12-10-session-export-mode-picker.zh.md)）只保留 `user/message` 与 `assistant/message` 的 text/image/file 块，丢弃其余一切事件。用户为阅读或分享而导出一个多代理会话时，会丢失赋予对话结构的父子协调文本、共享任务计划与定时任务，只能回退到完整导出——而完整导出又带上他们并不想要的工具调用与推理。精简产物可读，却恰恰在最需要可分享摘要的编排会话上不完整。

## Decision

精简在每份被包含的日志（根会话与 subagent 子会话）中保留五类内容，并维持不变的无泄漏承诺（[#823 replay 剥离](../bug-fix/2026-12-11-brief-export-replay-state-leak.zh.md)）：

1. 子会话：既有的 `subagents/<id>/` 递归精简过滤对每个子会话套用同样的保留规则。
2. 附件：引用只从保留事件收集，因此 `media/` 与 `files/` 恰好携带保留事件命名的对象（attachmentId 寻址的图片、sha 寻址的文件）；仅被省略事件命名的对象不会被读取。
3. 时间线：保留可忽略的 `plugin:timeline/*` 记录，`timeline-summary.json` 把终态任务树（每棵树以末次全量快照为准、`plugin:timeline/remove` 删除）折叠为任务 status、note 与 progress。`plugin:timeline/request` 捕获的模型请求被剥离，因为它携带推理与工具 payload，而记录身份（id、contextSeq、prefixLength）保留。组任务的 progress 与 status 从叶子派生，仅复现 Timeline 任务度量的这两个字段。
4. 父子协调：agent-message 转发与 subagent 结束通知是原样保留的 `user/message` 事件，`agent/inbox/spliced` 语义收件箱事件也保留。`send_message` 工具调用与结果仍被省略；协调文本已经由转发事件送达。
5. 定时任务：保留 `schedule/change` 事件，`schedule-tasks.json` 摘要涉及被导出会话的 Host 任务（id、title、规则、target、active 标志、prompt），经可选 `schedule` 服务目录读取并按 `involvedSessionIds` 过滤。原始 `schedule_create` 工具 payload 仍被省略。

schedule 服务经 `ctx.get('schedule')` 读取并收敛为本地只读目录的消费接口（`connectionOf` 模式），因此本包不新增对 schedule 或实验性 Timeline 包的依赖。两个摘要文件仅在有内容时写出；未挂载 schedule 服务的部署省略 `schedule-tasks.json`。完整模式逐字节不变且不写摘要。弹窗文案明列五类，并仍承诺不含工具调用与思考。

## Alternatives considered

**保留除工具调用与推理外的所有事件。** 否决：那会带上阅读产物不需要的运行时记录、attempt 与边界；精简是经策展的阅读导出，不是去掉工具的完整日志。

**引入 Timeline 折叠与 schedule 类型。** 否决：Timeline 是实验性包，发布包不得依赖它，且 schedule 服务是可选的。导出经持久日志泛读 Timeline 记录、经本地消费接口读取 schedule 目录，把两个 owner 的业务逻辑留在各自包内。

**原样保留 `plugin:timeline/request`。** 否决：其捕获的模型请求携带推理与工具调用 payload，会破坏无泄漏承诺。剥离 `request` 字段保留记录身份而不带 payload。

**仅从 `schedule/change` 事件派生定时任务摘要。** 否决：那些是冻结的历史会话内提醒，没有 rrule/target/active；当前 Host 任务存于 schedule 服务，因此目录才是任务摘要的权威来源。

## Consequences

编排会话的精简 ZIP 在对话之外携带其协调、计划与定时任务上下文，而推理与工具 payload 仍然缺失。终态时间线摘要只复现 Timeline 度量派生的 progress 与 status；Timeline 包拥有活度量，因此该度量的变更必须同步更新摘要投影。定时任务摘要反映导出时刻的当前 Host 任务状态，而非会话的历史任务状态。导出仍至多在内存持有一份子会话日志：时间线折叠保留终态树，绝不保留整份日志。

## Verification

`packages/session-query/session-log-export/tests/archive.host.spec.ts` 覆盖五类存在、推理/工具 payload 负对照（含被剥离的 `plugin:timeline/request`）、子会话递归、保留事件上的附件引用闭包、终态树折叠（末次快照、remove、组 progress）、定时任务摘要过滤与优雅缺省，以及完整逐字节一致。负对照已执行：新行为用例在变更前序列化器上 FAIL、在当前序列化器上 PASS，包套件在单 worker 下全绿。
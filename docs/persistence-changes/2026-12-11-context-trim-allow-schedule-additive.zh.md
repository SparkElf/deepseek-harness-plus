---
description: "记录持久化类型更改及其兼容性确认。"
kind: persistence-change
---

# 2026-12-11-context-trim-allow-schedule-additive

[English](2026-12-11-context-trim-allow-schedule-additive.md) | 中文

## 概述

确认自 2026-11-27 tip 以来的九项同版本持久化类型转换：user/message、developer/message 与 agent/inbox/spliced 中的 context-trim 消息来源 kind；allow 审批策略变体；schedule/change 的 run 回执与标题可选的 legacy create 记录；session/title-llm-request messages[] 的内容与来源联合新增；新的仅记日志事件 skill/invocation 与 skill/reference-read；以及 subagent/catalog 版本 4 载荷。

## 目录

- [声明](#declaration)
- [兼容性](#compatibility)
- [验证](#verification)
- [开发备注](#dev-note)

<a id="declaration"></a>
## 声明

```yaml persistence-change
schemaVersion: 1
id: 2026-12-11-context-trim-allow-schedule-additive
baseline: false
changes:
  - root: "event:agent/inbox/spliced"
    previous: "2026-11-24-session-auto-resume-source"
    after: "3be44bec4cb210d74d19460db2e319bd9a996e8fb7973e14d3035c72ac227f55"
    decision: same-version
  - root: "event:approval/policy"
    previous: "2026-09-11-initial"
    after: "a1ead5af30e87ac28be1b6b9f48a7ec64394f031cb7ce599965e1630d111ec29"
    decision: same-version
  - root: "event:developer/message"
    previous: "2026-11-24-session-auto-resume-source"
    after: "f9653168ee0463c877bc588b7fbdfbb8ea54d2a17e66846b9f90219bd356f95b"
    decision: same-version
  - root: "event:schedule/change"
    previous: "2026-09-18-schedule-optional-title"
    after: "f23e5886f45736a293db438a01be7d2a51842154e244b6b689e4b967de172bd2"
    decision: same-version
  - root: "event:session/title-llm-request"
    previous: "2026-11-24-session-auto-resume-source"
    after: "170c1cf4a7f70d13aa3c48440b887a043a0df010652559d4901ba9b1f7198b3d"
    decision: same-version
  - root: "event:skill/invocation"
    previous: null
    after: "f458d6f1855757e3dd16715ac1e6f234dc7613c2c35e28c8e9a3aabffe30948f"
    decision: same-version
  - root: "event:skill/reference-read"
    previous: null
    after: "c72f5bc8f72fc324fb860e4ccb633ca4a51895df6154266d0a9a67a145f92fc7"
    decision: same-version
  - root: "event:subagent/catalog"
    previous: "2026-11-02-subagent-catalog-names"
    after: "e4473d231b4e303853de5c31a1080869986937ee5d59b191fd69f4797879b61e"
    decision: same-version
  - root: "event:user/message"
    previous: "2026-11-24-session-auto-resume-source"
    after: "80c93a72b291c4af9c353cc5a0805436f9e0d6db4825b5670466da8489f2ff6d"
    decision: same-version
```

<a id="compatibility"></a>
## 兼容性

每项转换都在 SESSION_FORMAT_VERSION 4 内 additive；既有变体结构不变，既有记录不失效。

context-trim（feat(compaction) #792，e544d3d80e）合并一个 MessageSourceMap kind。MessageSource 可合并扩展，每个读取器对未知 kind 走 fall-through：模型请求重建把该消息保留为用户输入，Web Chat 显示为通用轮次触发行，因此旧读取器安全解释新日志，新读取器原样读取每个旧日志——与 2026-11-24-session-auto-resume-source 记录确认的机制相同。

approval/policy（base 0.2.3 对齐 e87b167f68、approval-allow-policy 补丁，以及 fix(snapshot) #747 d3560c115f）在 ask 与 never 之外新增 allow 字面量。该事件仅记日志（surface false）且 envelope 不变；新读取器原样读取旧 ask/never 日志，旧读取器把新 allow 值作为有效事件存储，其投影状态可由最后一条 policy 事件重建。

schedule/change（feat(plus) #314 acdfa5daa1 新增 run 回执；base 对齐 e87b167f68 拆分标题出现前的 LegacyScheduleRecord）仅新增联合变体。run-log projection 从旧的仅 dispatch 流与显式 run 回执两者派生近期运行，因此 run 回执出现之前写入的 Session 仍报告其 dispatch；历史 schedule/change 类型保持冻结且无运行时解释器，LegacyScheduleRecord 对标题出现前的事件把 title 放宽为可选。新读取器读取每个旧日志，旧读取器把新增变体作为有效 SessionEvent 读取。

session/title-llm-request messages[]（base 对齐 e87b167f68 新增 tool-addition 与 tool-removal 内容块；#792 新增 context-trim 来源）只改变可合并扩展的 ContentBlockMap 与 MessageSourceMap 联合，其读取器对未知变体走 fall-through，既有消息保持有效且双向读取安全。

skill/invocation 与 skill/reference-read（feat(tools) #738，8f2bb12e80）是新的仅记日志事件；旧读取器通过 envelope 的 ignorable 分类忽略未知事件类型，新读取器读取缺少它们的旧日志。

subagent/catalog（feat(plus) #481，2e08375acf）新增版本 4 载荷，其唯一新字段 sourceToolCallId 可选；版本 0 至 3 不变，旧读取器忽略新增版本，新读取器读取每个旧载荷。

<a id="verification"></a>
## 验证

pnpm exec vitest run packages/compaction/compaction-basic/tests/context-trim.spec.ts packages/interaction/user-approval/tests/projection.spec.ts packages/schedule/schedule/tests/domain.spec.ts packages/schedule/schedule/tests/recovery.spec.ts packages/subagent/subagent/tests/catalog.spec.ts packages/session/session-title-llm packages/skill/tool-skill/tests/tool-skill.spec.ts——242 测试通过：context-trim 19（trim 来源写入与表面替换）、approval projection 9（allow/ask/never 策略折叠）、schedule domain 91 与 recovery 30（change 解码＋冷重启 run-log 跨旧仅 dispatch 与新 run 流）、subagent catalog 30（版本 0-4 载荷折叠）、title-llm 17（请求 messages 重建）、tool-skill 46（invocation 与 reference-read 披露）。

<a id="dev-note"></a>
## 开发备注

无。

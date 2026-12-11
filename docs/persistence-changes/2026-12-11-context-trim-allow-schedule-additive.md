---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2026-12-11-context-trim-allow-schedule-additive

English | [中文](2026-12-11-context-trim-allow-schedule-additive.zh.md)

## Summary

Acknowledges nine same-version persistence type transitions since the 2026-11-27 tip: the context-trim message source kind in user/message, developer/message, and agent/inbox/spliced; the allow approval-policy variant; the schedule/change run receipt and legacy title-optional create record; the session/title-llm-request messages[] content and source union additions; the new log-only skill/invocation and skill/reference-read events; and the subagent/catalog version-4 payload.

## Table of Contents

- [Declaration](#declaration)
- [Compatibility](#compatibility)
- [Verification](#verification)
- [Dev Note](#dev-note)

<a id="declaration"></a>
## Declaration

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
## Compatibility

Every transition is additive within SESSION_FORMAT_VERSION 4; no existing variant changes structure and no existing record becomes invalid.

context-trim (feat(compaction) #792, e544d3d80e) merges one MessageSourceMap kind. MessageSource is merge-extensible and every reader falls through an unknown kind: model-request reconstruction keeps the message as user input and the Web Chat shows a generic turn-trigger row, so an older reader interprets a newer log safely and a newer reader reads every older log unchanged — the same mechanism the 2026-11-24-session-auto-resume-source record acknowledged.

approval/policy (base 0.2.3 alignment e87b167f68, the approval-allow-policy patch, and fix(snapshot) #747 d3560c115f) gains the allow literal beside ask and never. The event is log-only (surface false) and its envelope is unchanged; a newer reader reads old ask/never logs unchanged, and an older reader stores a new allow value as a valid event whose projection state is rebuildable from the last policy event.

schedule/change (feat(plus) #314 acdfa5daa1 adds the run receipt; base alignment e87b167f68 splits the pre-title LegacyScheduleRecord) adds union variants only. The run-log projection derives recent runs from both the older dispatch-only stream and explicit run receipts, so a Session written before run receipts existed still reports its dispatches; historical schedule/change types stay frozen with no runtime interpreter, and LegacyScheduleRecord relaxes title to optional for pre-title events. A newer reader reads every older log and an older reader reads the additive variants as valid SessionEvents.

session/title-llm-request messages[] (base alignment e87b167f68 adds the tool-addition and tool-removal content blocks; #792 adds the context-trim source) changes only merge-extensible ContentBlockMap and MessageSourceMap unions whose readers fall through unknown variants, leaving existing messages valid and bidirectional reading safe.

skill/invocation and skill/reference-read (feat(tools) #738, 8f2bb12e80) are new log-only events; an older reader ignores an unknown event type through the envelope's ignorable classification and a newer reader reads older logs that lack them.

subagent/catalog (feat(plus) #481, 2e08375acf) adds the version-4 payload whose only new field sourceToolCallId is optional; versions 0 through 3 are unchanged, an older reader ignores the added version, and a newer reader reads every older payload.

<a id="verification"></a>
## Verification

pnpm exec vitest run packages/compaction/compaction-basic/tests/context-trim.spec.ts packages/interaction/user-approval/tests/projection.spec.ts packages/schedule/schedule/tests/domain.spec.ts packages/schedule/schedule/tests/recovery.spec.ts packages/subagent/subagent/tests/catalog.spec.ts packages/session/session-title-llm packages/skill/tool-skill/tests/tool-skill.spec.ts — 242 tests passed: context-trim 19 (trim source write and surface replacement), approval projection 9 (allow/ask/never policy fold), schedule domain 91 and recovery 30 (change decode plus cold-restart run-log over old dispatch-only and new run streams), subagent catalog 30 (version 0-4 payload fold), title-llm 17 (request messages reconstruction), tool-skill 46 (invocation and reference-read disclosure).

<a id="dev-note"></a>
## Dev Note

None.

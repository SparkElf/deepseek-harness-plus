---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2026-12-17-session-agent-id

English | [中文](2026-12-17-session-agent-id.zh.md)

## Summary

Adds the optional SessionHeader.agentId direct Agent (bot) binding and writes it to the JSONL header line and SQLite header JSON.

## Table of Contents

- [Declaration](#declaration)
- [Compatibility](#compatibility)
- [Verification](#verification)
- [Dev Note](#dev-note)

<a id="declaration"></a>
## Declaration

```yaml persistence-change
schemaVersion: 1
id: 2026-12-17-session-agent-id
baseline: false
changes:
  - root: "JsonlHeaderLine"
    previous: "2026-12-03-session-origin-rewind"
    after: "a61ccf4d6ac454a8886fd73a62175d93b00d4504e165bae7ae0642225a1fc933"
    decision: same-version
  - root: "SessionHeader"
    previous: "2026-12-03-session-origin-rewind"
    after: "2cf48e3954e21476deea0bd9e9b6789485230960df88eb1ca889cafc920206bb"
    decision: same-version
```

<a id="compatibility"></a>
## Compatibility

Existing records remain valid: absent agentId keeps its meaning (the Session binds no Agent). Only the current writer records agentId; the V4 codec splits it around the frozen V2 header codec like the V4-only origins. Released JSONL and SQLite readers validate headers strictly and refuse an unknown agentId field before reading events, so older builds cannot misread, mutate, or truncate the Session; its bytes and events stay unchanged for a newer reader. Header readers that ignore the field treat the Session as unbound and keep the old preset-based fallback.

<a id="verification"></a>
## Verification

pnpm exec vitest run packages/session/session-format-v3-to-v4/tests/codec.spec.ts packages/session/session-persistence-jsonl/tests/jsonl.spec.ts packages/session/session-persistence-sqlite/tests/codec.spec.ts packages/session-query/session-query-sqlite/tests/query.spec.ts packages/session-query/session-query-sqlite/tests/sqlite.spec.ts packages/api/session-controller/tests/session-presets.host.spec.ts packages/api/session-controller/tests/session-projections.host.spec.ts: all tests passed, including the V4 agentId round trip and the JSONL/SQLite header codecs.

<a id="dev-note"></a>
## Dev Note

None.

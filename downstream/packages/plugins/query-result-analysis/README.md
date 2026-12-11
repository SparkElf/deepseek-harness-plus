# @sparkelf/dsh-query-result-analysis

English | [中文](README.zh.md)

Bounded, checkpointed batch analysis for immutable query-result references in DeepSeek Harness (DSH).

The plugin registers one model-facing tool:

```text
analyze_query_result({ resultRef, instruction, resumeAnalysisRef? })
```

## Ownership

This plugin owns bounded result reads, checkpoints, and hierarchical reduction. DSH's built-in `spawn` Subagent provider owns every model call in a durable local child session, while the normal AgentLoop owns provider-aware retry and request logging. The plugin does **not** own DataOps credentials, transport, SQL/API execution, or result storage.

It consumes the explicitly configured `readToolName`. The bundle default is the qualified name registered by a generic MCP client with `serverName: dataops`: `mcp__dataops__read_query_result`. Deployments that choose another MCP namespace must change `readToolName` to that registered tool name, so nested dispatch never guesses or bypasses the visible DSH tool registry.

```text
analyze_query_result
  -> DSH ToolRuntime nested dispatch
  -> mcp__dataops__read_query_result(resultRef, cursor)
  -> bounded immutable page
  -> durable child session with the current DSH provider/model
  -> checkpoint with child session id
  -> durable child-session reduction
```

The plugin never knows the DataOps URL, workspace token, database credentials, or source SQL/API details.

## Batching

Each page returned by the configured immutable-result tool is one analysis batch. A direct tool supplies that page as its canonical value; the generic MCP client's standard `{ content, structuredContent }` envelope supplies the same page in `structuredContent`. DataOps currently caps each result page by bytes before rows, so the plugin does not load the complete result into one model request.

Rows receive stable evidence labels derived from the immutable result reference:

```text
<resultRef>#row-1
<resultRef>#row-2
...
```

Batch summaries are reduced in bounded groups until one final summary remains.

## Model selection and retry

Each child inherits the active DSH session's latest durable `request/header` provider, model, reasoning effort, and configured token ceiling. `batchOutputMaxTokens` and `reduceOutputMaxTokens` can only lower that ceiling. Model credentials remain owned by DSH Settings/Credentials and provider plugins.

The plugin uses DSH's built-in, session-backed in-process `spawn` provider to create one durable child per batch or reduction call. Its normal AgentLoop applies the selected provider's retry policy, logs every request and output, and propagates cancellation from the parent tool execution. Children receive no tools, so analysis remains a bounded model-only operation.

## Durable checkpoints

A new analysis creates an opaque `qa2_<uuid>` analysis reference. Checkpoints live under the DSH-owned home directory:

```text
$DSH_HOME/query-result-analysis/<session-hash>/<analysisRef>.json
```

The file is atomically replaced after every completed batch and after final reduction. It contains the source result reference, instruction, completed batch summaries, next cursor, durable child session ids, and final summary when complete.

If an analysis fails after an analysis reference is created, the tool error includes:

```text
Resume with resumeAnalysisRef=qa2_...
```

Calling the tool again with the same `resultRef`, `instruction`, and `resumeAnalysisRef` resumes from the last **completed** result cursor. Already completed pages are not re-read. A completed checkpoint returns immediately without new result reads or model calls.

The checkpoint is deliberately outside the DSH session event vocabulary because it is operation progress, not model history. Every model-visible batch, reduction input, request configuration, retry, and output is instead owned by a normal durable child session. This preserves complete reconstruction without adding plugin event types to DSH core or making root-session reads depend on this optional package.

## Model Experience

### System Prompt Impact

The root Agent receives no extra system-prompt section. Each analysis child uses the batch or reduction persona documented above on top of the normal DSH child-session system-prompt sections.

### Tool Schema Impact

The root model sees one `analyze_query_result` tool. Successful results expose the final summary, row and batch counts, resume state, and every durable child session id used to produce the answer.

### Token Impact

Each immutable page enters one bounded child request. Reduction requests carry at most `reduceGroupSize` summaries, and the two output limits cap batch and reduction generations independently.

### KV Cache Impact

Each child is a separate session, so page data does not accumulate in one growing context. Stable personas and schemas remain cacheable within the provider's ordinary request-prefix rules.

## Profile bundle

The package declares a DSH bundle in `package.json`. Installing it with `dsh plugin --profile <name> add ...` appends its `cordis.patch.yml`, which registers the Host plugin:

```yaml
- insert:
    - id: query-result-analysis
      name: '@sparkelf/dsh-query-result-analysis'
      config:
        readToolName: mcp__dataops__read_query_result
        batchOutputMaxTokens: 1200
        reduceOutputMaxTokens: 1600
        reduceGroupSize: 8
```

The package has no browser half; its final summary is rendered through the normal DSH tool-result UI.

## Real UI acceptance

The standard `pnpm run test:system` entry discovers `tests/system/dataops-query.spec.mjs`. It requires a real DSH profile with a configured model and an active DataOps connection, the real DataOps services, and the current development database. `DSH_E2E_DATA_QUERY_PROMPT`, `DSH_E2E_DATA_QUERY_CHART_TITLE`, and `DSH_E2E_DATA_QUERY_ANALYSIS_MARKER` define the business question and visible result. The case explicitly skips when these inputs are absent and cannot count as product acceptance evidence in that state.

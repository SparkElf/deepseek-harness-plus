# dsh-image-hoist

English | [中文](README.zh.md)

Moves images from tool results onto user messages, only for routes whose upstream cannot read `function_call_output` images.

## Why it is needed

Some OpenAI-compatible upstreams **claim** image input support but never implemented the array form of `function_call_output.output` in the Responses API. An image arriving in a tool result as a data URL is **billed as a stretch of base64 text** instead of priced as an image. Both consequences are worse than "a plain error":

1. **Request explosion** — measured: one 502 KB PNG counts as **466,303** prompt tokens on that route; the same bytes attached to a user message count only **991**.
2. **The model never sees the image** — it can only guess from base64 characters. The probe image reads `7391`; the route answered `4217`, and another round answered `7639` — plausible-looking wrong answers.

And the failure is silent: the upstream wraps the 400 as `500 Upstream gateway error`, `isContextWindowExceededError()` does not recognize that sentence, so neither context-overflow recovery nor compaction can save it (the compaction request itself sends the full history and is rejected the same way).

## What it does

For the routes named in config, images move from tool results to the nearest preceding user message in the **model-visible projection**. **The durable log is untouched**: the image still belongs to the tool result that produced it, so the Web UI, exports, and anyone reading the session later still see the original.

```
read_image → tool/result（含 ImageBlock）
    ↓ session/event 观察（不 append）
    ↓ agent/pre-step：append 一条 image/hoist{targets}
    ↓ registerMessageProjection：把图片搬到用户消息
下一次 llm/stream：deriveMessages() 与请求一致 → 官方不变量通过
```

## Two mechanisms corrected by measurement

Before implementing I read the source and ran probes; two "obvious" approaches are actually wrong:

- **The projection cannot register on `tool/result`.** A standard surface event with a projection disappears from the surface node list, dropping the whole tool result from history. Only non-surface events may own a "rewrite other messages" projection, so the plugin writes its own `image/hoist` row.
- **No append inside `session/event`.** That callback runs inside the session's own append publication window; appending again throws `session append cannot reenter`. So the move happens in `agent/pre-step`: the loop awaits it before every `step/start` and before the following request, and it sits outside any append window.

## Two ordering facts from real sessions

- **The surface is model-visible order, not seq order.** A compaction replacement or system-prompt rewrite splices nodes; the list can look like `931, 880, 469, …`. Before/after relations are therefore judged by **node index**, never by comparing seq values.
- **Not every `user/message` is a user message.** The directory injects a `time-context` snapshot each step, and compaction inserts checkpoints; both are user-role rows, and **the nearest one is usually an injection**. Attaching the image to the clock row would place it under "Time sampled while preparing turn N" and move it again next step. Only rows with `source.kind === 'user'` are candidates.

When no real user turn precedes the tool result, the image belongs to **history already replaced by compaction**, and the checkpoint carrying that history is the honest landing spot: it summarizes that history, its position is stable, and unlike `time-context` it is written once. Skipping would instead leave those images in tool-result position — exactly the form this plugin exists to eliminate.

## Configuration

```yaml
- insert:
    - id: image-hoist
      name: '@sparkelf/dsh-image-hoist'
      config:
        providers:            # 空数组 = 完全禁用搬运
          - tokensfree_ds
        maxUserLookback: 200  # 向前搜索承载消息的节点上限
```

**The default changes no behavior at all**: with no provider named, the plugin only registers the projection (to replay already-recorded moves) and performs no new move.

## Verification

```bash
node test/projection.test.mjs        # 13 项折叠级检查，跑真实 foldSurface
node test/dryrun-real-session.mjs    # 对真实失败会话 dry-run
```

Dry-run results on the real failing session (session-8303fedf, 1445 events):

```
before: {"user":1, "tool":8}   ← 8 张图卡在工具结果里
after : {"user":6, "tool":0}   ← 全部搬到用户消息，工具结果清零
surface nodes unchanged: true (331 -> 331)
node identity preserved: true
replay determinism on real data: true
```

Mirror end-to-end (isolated DSH_HOME + port 3081, production untouched):

| | Plugin | Model answer | Note |
|---|---|---|---|
| Control | none | **4217** | wrong number, the typical symptom |
| Experiment | present | **7391** | correctly reads the probe image |

The session log proves the plugin works automatically:

```
seq18  read_image 调用
seq19  tool/result（含图片）
seq21  image/hoist {targets:[{targetSeq:19, userSeq:8}]}   ← 插件自动写入
seq23  request/header（投影已生效）
```

## Known constraints

- **Without this plugin mounted, `image/hoist` rows themselves are safely skipped** (the event carries `ignorable: true`; both `recoverable` and `strict` read modes measured).
- **But `image/offload` recorded under this plugin fails along with it.** This is a measured pit: `image/offload` indexes images by the **post-projection** message count — the form where "the carrier already holds the tool images"; folding the same log without this plugin cannot resolve the index, and the official code throws `image/offload: image index 0 does not exist` in `offloadMessageImages`, making the whole session unreadable from then on. Fixed in `@sparkelf/dsh-patch-image-offload-hoist-replay`: when hoist rows appear in the log, unresolvable positions are skipped (logs without hoist rows still hard-error), and `session-query` cold reads fold through the mounted projections.
- **One carrier holds multiple images.** Every image-bearing tool result between two user turns belongs to the earlier turn, so the projection must **accumulate** per carrier. Folding hands the projection the message view "before this event"; re-reading the carrier there would overwrite the previous image — older versions silently dropped images this way.
- Upstream compatibility cannot be probed. The defect is silent, so only **config declares** which routes need the move.
- This is a request-time projection; it does not change how the upstream actually bills. Once the upstream is fixed, remove the provider from the list.

## Delivery mechanism

**Our own plugin hangs on published extension points** — no fork of `@earendil-works/pi-ai`, no official package modified, using the public `sessions.registerMessageProjection()` and `agent/pre-step`. The projection's structure follows the official sibling implementation `@deepseek-ai/dsh-compaction-image-offload`.

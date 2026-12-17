# @sparkelf/dsh-proactive-agent

English | [中文](README.zh.md)

Personal proactive agent for DeepSeek Harness. One resident background heartbeat session + a filesystem-as-state `proactive-agent/` ledger + unified semantic payload delivery; zero new tables, no memory writes.

Design authority: `docs/design/proactive-agent.md` and `reports/proactive-agent-final-plan.md` (§2 Triggers and scheduling / §4 Decisions / §6 Delivery).

## What it does

- **Skill**: the bundled `proactive-agent` skill (25 task references, 8 folder categories); the heartbeat session wakes on schedule to load and execute; model callability follows the `proactive.enabled` master switch.
- **Scheduling**: the `proactive:` title-prefixed schedule set (heartbeat 30m patrol / digest 08:30 / friction 21:30 / idle-planner 03:00 / A2 Sunday 20:30, Asia/Shanghai), all delivered to the same resident heartbeat session — the first reserves a session id via `new_once`, the host revives and reuses it by id (`sessionController.resolveAgent`), only a genuinely missing session is `create`d, and every later schedule points at that session (the guardian-schedule precedent of the same shape).
- **Per-agent memory tasks**: when bot-agent's `botAgent` service is mounted, proactive schedules are owned by bot-agent's per-agent memory tasks (`记忆任务:<taskId>` automation tasks created for each bound agent); this plugin skips the legacy global schedule set and pauses leftover `proactive:` schedules. `proactive_deliver` and `proactive_ledger` writes read the calling agent's `memoryPolicyFor(agentId)` through `botAgent` and fall back to the global `proactive.enabled` switch. Without `botAgent`, the legacy global schedule set and `enabledTasks` remain the fallback.
- **Resident session identity**: titled 「超级助手后台」 (named by `sessionTitle`, never overwritten after a user rename); the working directory takes the stable workspace anchor (defaultWorkspace → registered launch directory → first non-group-chat workspace → process cwd, explicitly overridable by the `cwd` config), unchanged across release switches; workspace membership is registered via `workspaceRegistry.resolveByPath(cwd).attachSession` and pinned with `pinSession` (same caliber as the guardian session). An archived session (cleanup discretion) counts as missing: a unique resident is created under the stable directory with a `summary/` audit entry (the old session stays archived, never deleted); restarts/release switches no longer leak new sessions.
- **Super-assistant avatar**: `dressSession` binds the resident's agentPreset to bot-agent's built-in hidden resident bot (`RESIDENT_PRESET='bot-proactive-resident'`, avatar=`super`); the sidebar avatar is rendered by bot-agent from preset→bot.avatar, identical to the super assistant's session. Binding happens only while the session still runs the **deployment default preset** (`agentPresets.defaultId`, i.e. `selectedDefault ?? default`, not the plugin ctx's `composedPreset` — the plugin ctx is not mounted under preset generation and its composed preset is always undefined) or has no recorded preset (null); a preset the user picked manually is never overwritten (same principle as the title), and a skip logs an observable warn. This resident bot's persona is a background executor reinforcing the 「no memory writes」 iron rule, without the super assistant's memory-writing duties.
- **Closeout fallback summary**: at the close of every schedule/webhook turn of the resident session, if the model did not write a summary through `proactive_ledger` (e.g. an early NO_ACTION/SLEEP exit), code falls back to one `summary/` entry per turn event (outcome derived from the last output NO_ACTION/SLEEP/error + tokens + output excerpt); nothing is written while the master switch is off.
- **Directory ledger** (`<usersRoot>/<userId>/proactive-agent/`, default `$DSH_HOME/.memory/users/local/proactive-agent/`, outside the memory scan roots):
  - `proposals/{design,diff,skill,fix,misc,archive}` + an `index.md` list; frontmatter carries the 6 fields `id/task/type/thread_ref/feedback/created_at`; zero status: empty feedback = awaiting decision, a value → archive, >90d → archive.
  - `reports/` informational artifacts; `summary/` one md per run + `index.md` (with the incremental cursor); `inbox/` snapshots of untrusted external input.
- **Tools**: `proactive_deliver` (auto-resume-shaped delivery: withoutInitiator→resolveAgent→superseded→followup(agent-message)→flush) and `proactive_ledger` (directory reads/writes; writes are refused while the master switch is off, reads and user feedback stay available; summary/proposal/report writes must carry `task`, and a missing task reports the guiding error 「task is required for ledger action …; pass task=<task-id>」 instead of a bare segment refusal; read operations need no task).
- **Gating**: NO_ACTION without a real input source; no commitment extraction in 1:1 chats without third-party evidence; no guessing for meetings without a connector or explicit information; insights deliver only with ≥2 independent sources plus engineering consequences.
- **Idle Planner**: one prompt self-judges + 4 read-only Workers (search/fetch/read/inspect whitelist, no writes; failed retries ≤2/day counted by the day's summary; network-degraded output is marked 「未联网核验」).
- **Regression briefing**: triggered by the first user message after ≥6h of silence, aggregating active proposals + due commitments (optional `proactiveCommitments` seam) into a one-page L2 payload; ≤1 page per day, same-day merges.
- **Enable-switch linkage**: the settings key `proactive.enabled` (declared by the generic settings switch package); this package exposes the cordis service `proactiveAgent.applyEnabled/isEnabled/listScheduleIds/heartbeatSessionId` as the sole linkage executor: pause/resume of every `proactive:` schedule + the skill flag + the write gate + the toggle summary single writer. Ordinary memory/guardian dream is unaffected.

## Iron rules

- **No memory writes**: memory-processing requests are delivered to the memory guardian session through `memory_guardian_send`.
- **Zero new tables**: the filesystem is the state; action records = summary/ + the existing audit chain.
- **Zero-side-effect default**: read-only pre-work + proposals; writes/outbound sends/irreversible actions always require human approval.

## Configuration

| key | Default | Meaning |
| --- | --- | --- |
| `enabled` | `true` | Deployment-level fallback (when the settings namespace is absent) |
| `usersRoot` | `''`→`$DSH_HOME/.memory/users` | Memory users root (same root as kb) |
| `userId` | `local` | Personal scope owner |
| `cwd` | `''`→stable workspace anchor | Explicit override of the heartbeat session's working directory; empty = the default-workspace-first stable chain (unchanged across releases) |
| `enabledTasks` | `['A1','A2','B1','14']` | Legacy personal-edition default enabled set, used only when bot-agent's `botAgent` service is absent |
| `archiveDays` | `90` | Archive window for awaiting-decision proposals |

## Development

```bash
pnpm --filter @sparkelf/dsh-proactive-agent build   # tsc 声明 + tsdown ESM
pnpm --filter @sparkelf/dsh-proactive-agent test    # 包级 vitest（含 bundled 技能校验 skill.spec.ts）
```

Publishing goes through the repository tarball gate: `pnpm run publish:plugin -- --dir downstream/packages/plugins/proactive-agent`.

# Agent Note: Two-tab memory task library with a robot icon

Status: implemented

English | [中文](2026-12-20-memory-task-two-tabs-robot-icon.zh.md)

## Problem

The 智能体 → 记忆任务 page repeated the built-in catalog in a separate `记忆任务市场` tab that listed the same 28 built-in tasks as the `内置` tab, so users saw two sections with the same entries and had to choose which one to install from. Each card also carried a different gradient icon per task kind (violet stack, blue document, amber radar eye), which looked busy next to the skill center's uniform card rows.

## Decision

**Remove the `记忆任务市场` tab.** `MemoryTasksPanel` keeps only the `内置` and `个人` tabs. The built-in tab is the single place for the built-in catalog; its row `…` menu keeps `安装到本地` (idempotent `memory-task-install`, marking `installedFrom`) and `复制` (`memory-task-copy`, independent copy), and the market-only trailing `安装到本地` button and `已安装` tag are gone. Locale keys `memoryTasksTabMarket`, `memoryTaskMarketHint`, and `memoryTaskInstalling` are removed; the empty policy-picker hint points to `记忆任务` → `内置`.

**One robot icon for every memory task.** `MemoryTaskIcon` draws a single 36×36 gradient robot head (rounded head, antenna, side ears, two eyes, mouth) for every task kind instead of per-kind glyphs. The `kind` prop stays optional and only feeds `data-memory-task-icon`; cards pass the task kind as before.

This supersedes the market-tab and per-kind-icon parts of [memory task library UI](../feature/2026-12-17-memory-task-market-ui.md); install semantics, durable mirroring, and the disclosed tools are unchanged.

## Alternatives considered

**Keep the market tab as an alias of `内置`.** Rejected: two tabs listing the same 28 tasks with the same actions doubled the navigation and kept the market wording the user asked to remove.

**Reuse a single kind-agnostic icon from ui-primitives.** Rejected: `IconAgentPresetOutline` is a network-node glyph, not a robot; a self-contained gradient robot head matches the card tile without a new shared icon dependency.

**Keep per-kind icons inside the robot shape (color variants).** Rejected: the user called the per-kind icons ugly; one uniform mark keeps the card grid calm and lets the kind pills and tooltip carry kind information.

## Consequences

- Users open `内置` to browse built-in tasks and install or copy one into `个人`; the `个人` tab remains the only place to edit, toggle, copy, or delete local tasks.
- No UI entry renders a `记忆任务市场` tab or copy; the model tools and skill still perform install and copy through `memory_task_install` and `memory_task_copy`.
- Every memory task card shows the same robot icon; kind, dimensions, and memory types remain in the tooltip and editor.

## Testing

`packages/plus/bot-agent/tests/memory-tasks-panel.client.spec.tsx` asserts two tabs, the absent market tab button, robot-icon attributes on every card, and install from the built-in row menu. `skill-carrier.spec.ts` covers the renamed `references/install.md` section; `memory-task-install.spec.ts` keeps install idempotency and disclosure coverage.
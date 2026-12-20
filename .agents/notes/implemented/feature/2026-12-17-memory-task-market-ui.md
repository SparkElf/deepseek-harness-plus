# Agent Note: Memory task library UI, durable local installs, and disclosed memory-task tools

Status: implemented

English | [中文](2026-12-17-memory-task-market-ui.zh.md)

## Problem

The memory task library was a flat list of built-ins and user tasks with a Copy button on every row, so users could not tell built-in recommendations from local tasks, could not install a built-in for customization, and had to scroll a long checkbox list of every built-in task in an agent's Memory policy. Local tasks also had no configurable persistent directory for the team edition, and the model had no memory-task tools or skill to manage tasks or bind them to agents.

## Decision

**Skill-center-shaped memory task library.** The `记忆任务` tab has two sections (`内置` / `个人`), a search field, kind filter pills, skill-center-style rows with a robot icon, one-line summaries, enable switches and `…` menus, and a modal editor for creating/editing local tasks. Built-in tasks stay read-only; the built-in tab lists the 28 recommendations and its row menu installs or copies one as a local copy. The original `记忆任务市场` section was removed in [two-tab memory task library with a robot icon](../simplification/2026-12-20-memory-task-two-tabs-robot-icon.md).

**Built-in install creates one local copy.** The `memory-task-install` route and `MemoryTaskService.install` clone a built-in into `builtin: false` with `installedFrom` set to the source id, idempotently per source. `memory-task-copy` clears `installedFrom` so copies are independent. The agent Memory policy candidate list shows only local tasks (`builtin: false`); legacy built-in ids already bound remain as removable chips so existing default policies stay intact.

**Searchable multi-select memory policy.** `BotDetail` replaces the checkbox grid with `MemoryTaskPicker`: removable selected chips, a search input filtering local candidates, click-to-toggle multi-select options, a selected count, and an empty hint pointing to the built-in tab when no local task exists.

**Durable local install directory.** The plugin gains `config.memoryTasksDir`. When set, local tasks are mirrored as `<taskId>.json` (staged write and rename, mode 0600), missing files are hydrated into a fresh domain on boot, invalid files warn and skip, and deletion removes the file. The team profile sets `plus-bot-agent.config.memoryTasksDir` to `dshHomePath('memory-tasks')`, which resolves under `$DSH_HOME` on the persistent workspace volume.

**Bundled memory-task skill and disclosed model tools.** `skills/memory-task` (SKILL.md + references/tasks.md, install.md, binding.md + icon + zh translation) is registered by the bot-agent skill carrier next to `agent-authoring`. `src/skills.ts` parses frontmatter `sections` into `metadata.sections` on both catalog candidates and loaded definitions. Seven model tools (`memory_task_list/create/update/delete/copy/install/bind`) share `MemoryTaskService` with the HTTP routes and are registered with `group: 'memory-task'` and `disclosure: { default: 'hidden', unlockBy: ['skill:memory-task'] }`; the skill's `sections` binds that group to its three references, so the tools appear only after a bound reference is read. `memory_task_bind` rejects built-in ids until installed locally.

## Alternatives considered

**Allow binding built-in ids directly.** Rejected: built-ins are package-owned and read-only, and the explicit local install step keeps an agent referencing an editable copy.

**Store local tasks only as standalone JSON files.** Rejected: the `memory_tasks` storage domain already owns validation, ordering, and route reads; the directory is a durable mirror that hydrates missing rows rather than a second source of truth.

**Give each memory-task reference its own tool group.** Rejected: the seven operations share one domain and the skill's sections already gate the whole group; separate groups would only split references without changing token exposure.

## Consequences

- Built-in tasks appear read-only in `内置`; uninstalled entries stay out of `个人` and out of the policy candidate list.
- Legacy bots whose `memoryPolicy.taskIds` name built-in ids keep those bindings and show them as removable chips; new selections require a local task.
- Disk mirror failures do not roll back domain writes but log a warning; a configured directory must be writable for local installs to survive profile rebuilds.
- The memory-task tool schemas stay hidden until a bound reference is read, then remain visible for the session.

## Testing

`packages/plus/bot-agent/tests/memory-tasks-panel.client.spec.tsx` covers the two tabs, search/category filters, editor validation, copy/toggle/edit/delete menus, and built-in install from the row menu. `bot-detail.client.spec.tsx` covers the searchable tag picker, local-only candidates, chip removal, and selected count. `memory-task-install.spec.ts` covers install idempotency, copy source clearing, the `memoryTasksDir` mirror/hydrate/delete path, and tool group/disclosure registration plus bind enforcement. `skill-carrier.spec.ts` covers both bundled skills, `metadata.sections` passthrough, references, icons, and the publish whitelist. `memory-tasks.spec.ts` and `memory-task-routes.spec.ts` stay green for catalog, validation, reconciliation, and CRUD.

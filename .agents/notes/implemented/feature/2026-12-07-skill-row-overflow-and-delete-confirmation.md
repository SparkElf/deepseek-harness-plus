# Agent Note: Skill row actions live in the overflow menu, deletion confirms in a dialog

Status: implemented

English | [中文](2026-12-07-skill-row-overflow-and-delete-confirmation.zh.md)

## Problem

The skill market row carried a visible publish CTA beside the model-invocation switch and the overflow trigger, so the row surface mixed a primary marketing action into a management list; a user screenshot report asked for the calmer installed-row shape where every secondary action lives behind the `⋯` menu. Deletion meanwhile ran through the native `window.confirm`, which the page cannot theme or capture, and a failed delete replaced the whole list with the page error state instead of keeping the row and reporting the failure.

## Decision

Inside `packages/plus/ui-skill-center` only: the row surface keeps the switch and the overflow trigger, and the menu holds, in order, publish/resubmit or unshare (eligible non-bundled rows), detail, and the danger delete action behind a `separatorBefore` hairline. Delete gating stays source-driven: a bundled row renders the delete item disabled with `disabledReason` (内置技能不可删除) so the rule is discoverable as a tooltip; symlinked and pathless rows keep the item hidden; a skill that owns its file gets the enabled danger item. This supersedes the row-action layout of [skill center market UI](2026-12-04-skill-center-market-ui.md), which kept the publish CTA inline.

The page replaces `window.confirm` with a `Modal` confirmation that names the skill (`delete.confirm` takes `{name}`) and states the recoverable `.trash` move; the destructive footer button uses the error-ink outline treatment the workspace delete dialog established. Confirming calls the existing delete route and reloads the list; a failure closes the dialog, keeps the row, and reports into one `createDeleteNoticeSource()` behind a `shell.overlay` entry (`DeleteNotice.tsx`), so the warning toast outlives the panel the deletion started in. A successful deletion raises no banner: the refreshed list without the row is its own confirmation. The detail inner page keeps its own action row unchanged, and the host delete route is untouched.

## Alternatives considered

**Keep the publish CTA inline.** The 2026-12-04 decision rejected moving it because publishing read as the row's primary action and the specs located the visible button. An explicit user directive reversed that judgment: the row is a management surface, publishing is secondary, and the specs now open the menu instead.

**A page-local toast for the failure.** Rejected: the notice would disappear when the user leaves the panel, and the UI feedback rule asks for an app-wide host; `shell.overlay` is the established seat (ui-schedule's delete toast, bot-agent's archive guard).

**`RiskConfirmation` with its acknowledgement checkbox.** Rejected: the move is recoverable from `.trash`, so a plain confirmation dialog matches the stakes; the checkbox gate belongs to irreversible operations.

**Hide the delete item on bundled rows.** Rejected in favor of the disabled item with its reason: the lead's report allows either, and the disabled tooltip teaches the built-in rule instead of leaving the menu silently shorter.

## Consequences

The row reads as one switch plus one menu on every source group. The publish/plaza/scope specs open the overflow menu before locating 上架/重新提交/取消共享, the styles spec drops the removed `.rowCta` touch-target assertion, and new specs cover the confirmation flow (cancel, confirm-and-reload, pending state, failure report) and the notice source/overlay. The package gains a `shell.overlay` registration and a `ui-layout` project reference; `dsh.client.inject` names the layout edge. The host route still resolves paths itself, so the UI gate is presentation, not the trust fence.
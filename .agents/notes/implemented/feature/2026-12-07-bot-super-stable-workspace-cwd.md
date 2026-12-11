# Agent Note: The super session is created and kept in a stable deployment workspace

Status: implemented

English | [中文](2026-12-07-bot-super-stable-workspace-cwd.zh.md)

## Problem

The creation cwd was the head of the workspace registry's display order (`list()[0]`). Newly created workspaces prepend to that order, and the group-chat plugin creates one workspace per room (`<home>/group-chat/rooms/<id>`, titled `群聊·<name>`). A super-reinit — or a boot setup whose retries land after a room join — therefore created the super session inside a room directory; the schedule service joins the session to the workspace registered at that cwd, and the ui-workspace browser hides room groups entirely while keeping their sessions accounted, so the pinned super row vanished from the sidebar's top level. Workspace membership validates against the session's immutable creation cwd, so a mis-registered session cannot be re-homed in place.

## Decision

**Stable creation cwd.** `selectSuperSessionCwd` resolves, in order: the registry's durable `defaultWorkspace` (a new public getter over the first-use `defaultWorkspaceId`), the workspace registered at `process.cwd()` (the same anchor `session-controller` uses for a workspace-less new session), the first non-room workspace in registry order, then `process.cwd()` itself. Room recognition mirrors the ui-workspace browser rule: the path contains `/group-chat/rooms/` or the title starts with `群聊·`.

**Boot migration of a room-registered marker.** Setup detects that a room workspace owns the marker session, archives it with `stopActivity` (its content stays preserved in the archive), and rebuilds it at the stable cwd with a fresh greeting and marker. The sequential writer (`runSuper`) admits the super session's own sanctioned archives — reinitialization and this migration — while every external archive path stays refused by the `workspace/session-archive-admission` guard.

## Alternatives considered

**Re-home the existing session through a `workspace-root/change` event.** Rejected: workspace membership validates the immutable stored header cwd, not the working-directory projection; the session would remain filtered out of the target workspace's member list.

**Move only the membership record (a reconcile-style registration edit).** Rejected for the same reason: the entity's `sessionIds` projection filters members by header cwd, so a moved registration is filtered out and warned.

**Hide or re-sort room workspaces in the client instead.** Rejected: the session would still be created in the room directory and stay invisible to the workspace browser; the root cause is the creation cwd, not the rendering.

## Consequences

- A deployment without an initialized default keeps the previous creation directory when the order head is an ordinary workspace; the launch-directory anchor adds stability wherever it is registered.
- A migrated deployment greets once more for the new incarnation; the previous conversation remains readable through the archived filter.
- The `defaultWorkspace` getter is undefined before first-use initialization and after the default workspace's deletion, while the durable initialization marker persists.
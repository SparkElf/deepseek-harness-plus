# Agent Note: Move the Plus-owned MCP server package to the SparkElf scope

Status: implemented

English | [中文](2026-12-12-mcp-server-sparkelf-scope.zh.md)

## Problem

The Plus-owned MCP server package — now at `packages/plus/mcp-server` — carried the name `@deepseek-ai/dsh-mcp-server` while sitting in the official `mcp` group: neither the old nor the new official base tag contains it, and neither npm scope ever published it (both 404). The team, intranet-team, and police editions mount it as a bundle row, but no dependency table pinned it, so a registry installation of those editions could not resolve the bundle — only source-mirror builds linked it from the workspace. The 0.3.0-alpha.1 base upgrade requires both editions to install green from the registry, which exposes the gap. Publishing under `@deepseek-ai` is not available to this repository, and an alias that keeps the official name for a Plus-only package would be an undeclared fork of the official namespace.

## Decision

Move the package to `packages/plus/mcp-server` and rename it to `@sparkelf/dsh-mcp-server`, the scope this repository publishes. The edition bundle rows, the edition package lists, `dshPlus.profile.dependencies`, the plugin-entry export allowlist, the tsconfig reference, the test fixtures, and the design and skill prose move to the new name in the same commit. The package joins the Plus version line (`bump-plus`), publishes through the `publish-package` tarball gate, and its `@deepseek-ai/dsh-*` peers widen to `>=0.3.0-alpha.1`, the base this release verifies. The repository field points at `SparkElf/deepseek-harness-plus`.

## Alternatives considered

- Publish under `@deepseek-ai`: rejected — the scope belongs to the official publisher; missing publish authority is a release blocker, not a reason to change scope or publish under the owner's name.
- Keep the official name and alias it to a `@sparkelf` build: rejected — the alias mechanism exists for republished patched official packages; a Plus-only package wearing the official name is an undeclared fork of that namespace.
- Keep team editions source-built and verify them with a local distribution source: rejected — the acceptance contract installs both editions from the registry, and a source-only path hides the resolution gap from consumers.

## Consequences

Registry installations of team, intranet-team, and police resolve the MCP server bundle from the published `@sparkelf/dsh-mcp-server` pin. The package was never published under either name, so no external consumer breaks. The workspace image consumes the intranet-team edition declaration and needs no separate pin change; no image, dataops, or profile-template file referenced the old name.

## Verification

A repository-wide grep finds no remaining `@deepseek-ai/dsh-mcp-server` reference outside this note's history; `verify-plus-governance` passes the reviewed dependency table; Phase 5 installs both editions from the registry and mounts the MCP server bundle.

## Related

- [Plugin ownership and distribution](../architecture/2026-08-20-plugin-ownership-and-distribution.md) — registry scope is part of ownership.
# Agent Note: The personal edition excludes the plugin market

Status: implemented

English | [中文](2026-12-06-personal-edition-no-plugin-market.zh.md)

## Problem

The personal edition default-mounted `dshmarket`, whose browser half registers a sidebar market row. The individual product wants no plugin market. The market's host also auto-mounts client-only dependencies at startup (`mountClientOnlyDeps`: the profile's `dependencies` minus its `bundles`, shimmed when no bundle layer already names them), so dropping the bundle must not drop a mount the edition still needs.

## Decision

`dshmarket` leaves the personal edition's `bundles` and `packages`; the team and intranet-team editions keep it. The editions still differ only in their manifest, not in the shared patch set ([plus patch layer ownership](../architecture/2026-10-30-plus-patchset-and-component-ownership.md)).

In a bare personal projection the market's only client-only auto-shim is `@deepseek-ai/dsh-client-ui-office-frame-forwarding`; every other client-only dependency is already mounted by a bundle layer. The Plus patch layer inserts that one package explicitly (row `plus-office-preview`), so the personal mount set stays whole without the market. The package declares `dsh.client` and no `dsh.bundle`, so no bundle row carries it, and its Client registers native preview only when the Host reports local Desktop rendering — Web and headless profiles keep their existing fallback preview. The official `office-frame-forwarding-bundle` is Desktop-only and owns the row in Desktop compositions. The base `plugin_manager` tool installs bundles independently of `dshmarket`.

## Alternatives considered

**Keep the market host and hide the sidebar row.** Rejected: the market's only personal mount responsibility is one client-only package that a declarative Plus insert replaces, so removing the bundle is cleaner than carrying a hidden host and a client-side suppression.

**Drop `office-frame-forwarding` from the personal mount set.** Rejected: it would shrink the mount set the edition ships today. The explicit insert preserves the mount; the package stays a personal dependency through the patch set's redirect.

## Consequences

The `plus-office-preview` insert keeps the personal client-only mount set whole without depending on the market's auto-shim: the market's bundle-layer check skips its shim once the Plus layer names the package, so the insert and a mounted market do not double-mount. The editions still differ only in their manifest, not in the shared patch set. The exclusion itself is reversed by [the sidebar-row decision](../bug-fix/2026-12-07-personal-market-sidebar-row-only.md); the insert and its rationale remain.

## Verification

`market-edition.spec.ts` reads the shipped manifest and patch layer: personal excludes `dshmarket`, team keeps it, and the Plus layer inserts `office-frame-forwarding`. Bare projections of both editions confirm the personal client-only shim diff is empty and the team mount set is unchanged (the market's bundle-layer check skips its shim once the Plus layer names the package). A working-tree `plus-130` mirror boots the personal profile and its sidebar carries no market row.

## Related

- [The personal edition keeps the market without its sidebar row](../bug-fix/2026-12-07-personal-market-sidebar-row-only.md) — partially superseded: the user's decision reverses the personal exclusion and keeps the market's install and auto-mount features; the `plus-office-preview` insert and its rationale remain, and the restored market defers to that bundle-layer row.

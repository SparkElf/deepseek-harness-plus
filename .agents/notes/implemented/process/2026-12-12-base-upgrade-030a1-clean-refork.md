# Agent Note: Upgrade the Plus base to 0.3.0-alpha.1 by clean re-fork

Status: implemented

English | [中文](2026-12-12-base-upgrade-030a1-clean-refork.zh.md)

## Context

The Plus base moved from official `dsh-v0.2.3-alpha.4` to `dsh-v0.3.0-alpha.1`. The upgrade mandate forbids incremental file-swaps of official packages: the official layer must be pure upstream and self-consistent, and every Plus fork must travel through `dshPlus.patchSet` or a Plus-only package.

## Decision

Rebuild the official layer from the pure new tag, rebase the 59 existing patch entries onto the new official API, and re-declare the previously baked Plus behavior as 137 residual entries (`republish: false` with a reason), for 196 entries total. A byte-reproduction assertion applies all 196 patches in order to the pure new tag's `packages`/`apps` and requires the result to equal the merged official layer exactly. Plus-only alignment migrates the knowledge-base guardian to `ctx.agents`, moves the Plus-owned MCP server to `packages/plus/mcp-server` under `@sparkelf/dsh-mcp-server`, and widens plugin requirement floors without dropping old-base support.

## Rationale

The iron rule keeps the official layer auditable: a reader can reconstruct the fork from pure upstream plus declared patches. Re-declaring baked residuals prevents behavior loss when a patch is retired, and the byte assertion proves the declaration is complete rather than approximate.

## Consequences

A base re-fork reaches documentation, manifests, and export faces beyond runtime code. The first push ran only focused tests and missed six contract gates whose prose/manifest/export faces drifted with the exec-host rename, the MCP server move, and the connectors detail retirement: product-use, plugin-entry-exports, plugin-packages, persistence-formats, persistence-changes, and package-paths. Lesson: run the full `check:ci:contracts` suite locally before pushing a base re-fork, not focused tests alone. The persistence history forked where a Plus acknowledgement and a new upstream note succeeded the same parent; reconcile by re-parenting the Plus record onto the upstream tip and regenerating its snapshot from the merged source (`persistence-changes --update`). The declarations before-baseline for a `base-upgrade` pull request is the new official tag, so intentional upstream breaking is carried by the upgrade guides while the verdict still reds on a fork drop of a new upstream export. The declarations verdict also exposed an emission-caliber asymmetry: the official tag compiles with typescript6 (individual `export declare const a` declarations) while the fork locks tsrs (one destructured `export declare const { a, b }`), and the declaration inventory only read identifier-named variable exports, so it falsely reported the destructured names as dropped. The inventory now reads through object and array binding patterns, making the verdict accurate for either emission form; a dropped name still reds. Publishing must wait until every manifest fix is merged: the alpha.261 bundle was published before the prose-residual path fix landed, so the registry tarball carried a manifest that fails `dsh-plus apply`, breaking registry consumers. The defective alpha.261 was deprecated (non-destructive) and the family bumped to alpha.262 to carry the fix. A `republish:false` entry's optional `packages` must be relaxed in BOTH the redirect derivation (`manifest.ts deriveRedirects`) and the patch-set parser (`patch-set.ts sourceTarget`); relaxing only one leaves `dsh-plus apply` rejecting source-carried prose entries, which forced successive alpha.262/alpha.263 corrections. Lesson: between a publish dry-run and the actual publish, master can advance; re-verify the packed tarball's manifest against the merged source, and never publish a distribution whose manifest fixes are still unmerged. Lockfile regeneration must align to the upstream committed generation; see [pi-ai sibling pinning](2026-12-12-pi-ai-sibling-version-pinning.md).

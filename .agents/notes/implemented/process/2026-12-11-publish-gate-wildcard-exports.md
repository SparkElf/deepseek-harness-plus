# Agent Note: Publish gate expands wildcard exports and collects every condition

Status: implemented

English | [中文](2026-12-11-publish-gate-wildcard-exports.zh.md)

## Problem

`verify-package-main.mjs` read each exports entry's `default` condition alone and compared the target to the tarball file list as a literal path. Two measured failures follow. `@sparkelf/dsh-client-ui-skill-center@0.2.9-alpha.150` declares `"./assets/*": "./lib/assets/*"`; the literal comparison rejected every pack even with the assets present, so alpha.150 and alpha.151 shipped through the `DSH_PUBLISH_GATE=1` pnpm override path instead of the gate (reported by the volume-gate-bars-icon batch, 2026-12-10). A wildcard subpath declared with `import` alone passed with an empty asset directory, because no `default` condition meant no check at all: every `./assets/*` import would fail at runtime while the gate reported ok.

## Decision

The gate collects every string target an exports entry promises: direct string targets and every condition (`default`, `import`, `require`, `types`, nested conditions), with labels naming the condition path (`exports["./assets/*"].import`). `null` targets stay skipped — a blocked subpath promises nothing. A target containing `*` is a pattern: the tarball must carry at least one matching file, `*` matching any run of characters including `/` as Node's exports resolution does. Literal targets keep the exact-file check. A pattern failure reads `no tarball file matches <pattern>`, distinct from a missing literal file. Array fallback targets and a string-valued `exports` field remain unchecked; no workspace package declares either form.

## Alternatives considered

**Skip wildcard entries.** Skipping passes every wildcard package, including one whose pattern matches nothing — the leak direction of the gap. The manifest promises the subpath, so the tarball must carry at least one file behind it.

**Expand wildcards but keep default-only collection.** That fixes the false rejection of valid wildcard packages and leaves the import-only leak: a subpath whose only condition is `import` is a real entry for ESM consumers.

**Require a specific file for each pattern.** Patterns name an open-ended set; pinning one literal file re-introduces the literal reading that rejected ui-skill-center. At-least-one-match is exactly the promise the manifest makes.

**Repair the violating packages in the same change.** The gate fix discloses the inventory; each package's manifest or build repair belongs to its owner's batch.

## Consequences

Valid wildcard packages (the ui-skill-center shape) pass the entry-file gate. The negative controls are pinned in `downstream/packages/plugins/dataops-managed/tests/package-main-gate.spec.ts`: an import-only wildcard with no matching file rejects, a wildcard default with no matching file rejects with the pattern message, matched patterns pass across directory separators and suffixes, and a bare directory entry never satisfies a pattern. The tightened collection exposes pre-existing manifest/tarball gaps as a disclosure list (scan oracle: `npm pack --dry-run --ignore-scripts` file lists for every tracked non-private package); repairing those packages is outside this change.

## Related

- [Publish downstream plugins from the monorepo](2026-12-10-publish-downstream-plugins-from-monorepo.md) owns the gate port this decision refines.
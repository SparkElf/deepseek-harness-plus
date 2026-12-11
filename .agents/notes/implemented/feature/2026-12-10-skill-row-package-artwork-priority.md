# Agent Note: Skill row package artwork priority

Status: implemented

English | [中文](2026-12-10-skill-row-package-artwork-priority.zh.md)

## Problem

Skill center rows rendered only the semantic needle-table mark, so a bundled skill whose package ships a brand icon (the DolphinScheduler dolphin, the proactive-agent radar, the data-insight chart) wore a generic file glyph instead of its package artwork. The plugin page already serves package icons through the boot metadata resolver; the skill center's list route did not carry them, and the row icon component had no image path.

## Decision

The list route serves the owning package's declared icon for bundled skills. For each bundled registry skill it resolves the instruction file path, walks up to the nearest `package.json` naming an npm package, and reads that package's metadata through `readPluginMeta` from `dsh-app-boot` — the same resolver the plugin page uses, with the manifest path as the resolution base so the installed copy that holds the skill answers. The walk stops at a `node_modules` boundary so a loose skill never inherits the profile manifest above it. One package is read once per list call; the result travels as `SkillEntry.icon`, a data URL. User, project, and runtime skills are not resolved: package artwork belongs to bundled rows, and a project skill must not inherit the viewing repository's icon.

`SkillFileIcon` owns the priority: a served `artwork` data URL renders as an `img` at the requested edge with `object-fit: contain`, the plugin page's manifest-image treatment; a load failure records the failed URL and returns the position to the semantic mark, and a different URL tries again. Without artwork the semantic mark is unchanged. `SkillRow` passes the served icon; market rows share the same component and priority, and keep the semantic mark while no served icon exists for remote entries. The detail head wears the served icon too, and a skill-level `icon.svg` takes priority over the package icon; [per-skill icon and gradient priority](2026-12-10-per-skill-icon-gradient-priority.md) owns that extension. The semantic mark design itself stays as [left-aligned 880 frames and semantic file icons for skills](2026-12-04-ui-width-and-semantic-skill-icons.md) shipped it; this note adds the artwork priority above it.

## Consequences

Bundled rows show their package brand mark in both themes wherever the package declares a valid icon and the skill ships no own `icon.svg`; packages without one keep the semantic mark, so the needle table remains the fallback owner. The list route pays one metadata read per distinct owning package per call, bounded by the resolver's 256 KiB icon cap. A package whose manifest declares an icon the resolver rejects serves no icon and keeps the semantic mark rather than failing the list. The plaza's remote entries keep the semantic mark; the detail-head and skill-level extensions are owned by [per-skill icon and gradient priority](2026-12-10-per-skill-icon-gradient-priority.md).

## Alternatives considered

Resolving icons in the client from the plugin-manager bundle list was rejected: bundled skill packages are not all top-level bundles, and name matching between skills and packages is not a contract. Duplicating the manifest-icon read inside the skill center was rejected: the boot resolver owns icon validation (media types, size cap, package containment), and a second copy would drift from it.

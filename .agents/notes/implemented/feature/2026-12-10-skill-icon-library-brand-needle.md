# Agent Note: Skill icon library and brand-needle priority

Status: implemented

English | [中文](2026-12-10-skill-icon-library-brand-needle.zh.md)

## Problem

The per-skill icon chain ([per-skill icon and gradient priority](2026-12-10-per-skill-icon-gradient-priority.md)) lets each skill wear its own `icon.svg`, but the marks were drawn ad hoc per package with no single source, provenance, or license record, and most project/user skills had no icon at all. Separately, the shared `semanticFileKind` resolver reads a connector skill's routing description before any brand token: DingTalk, Feishu, and WeCom descriptions mention documents, sheets, or slides, so those skills were judged as excel/ppt/word file badges instead of wearing their brand logos. The user ruled on 2026-12-10 to build an owned icon library — official file icons, brand logos reused across every brand-related skill, and original filled colorful rounded gradients — covering the whole skill inventory without deferral.

## Decision

The library lives at `packages/plus/ui-skill-center/icon-library/` (skill-center package-owned, shipped via the `icon-library/**` `files` entry), not in an archived plugins repository or an external repository. `manifest.json` records every asset's `source`, `url`, `license`, `brand`, `skills` mapping, `sha256`, and `bytes`, plus a trademark nominative-use policy. Brand logos come from first-party connector SVGs (dingtalk/feishu/wecom/tencent-meeting/tencent-docs/notion/linear), simple-icons CC0 (github/wechat), LobeHub lobe-icons MIT color variants harvested through the GitHub contents API (deepseek/obsidian), the shared gradient artwork (docker/python), and the ego lite vendor mark vectorized from its official monochrome PNG. Monochrome marks (GitHub, WeChat, ego lite) are recolored to a theme-neutral or official brand color for dual-theme visibility, each adaptation recorded. Original gradient icons are generated from `subjects.mjs` subject templates and hue families; icons already on master are reused verbatim.

`src/client/skill-brand.ts` owns a brand-needle table that resolves a brand from the skill name before the shared resolver's description pass, fixing the connector misjudgment at the name pass. `SkillFileIcon` resolves: served artwork → brand-needle logo → git-workflow override → shared semantic mark. The brand logos render from `src/client/assets/brands/` (the tsdown package-asset route, `./assets/*` export, `lib/assets` in `files`); the shared base table and the bot scope selector are unchanged. `build-icons.mjs --sync` places per-skill `icon.svg` beside each instruction file: package skills (connectors, officecli data-dashboard, frontend-dev three skills) ship via their `files` whitelist; monorepo `.agents/skills` copies reach the workspace through `sync-harness-skills.sh`; dataops-repository and user-level skills are placed locally, their own repositories owning those commits. The git-workflow skills keep the approved git gradient rather than a GitHub logo.

## Consequences

Every listed skill resolves a brand or gradient mark; the connector misjudgment is fixed without republishing the official connector packages, because the brand needle draws the logo on mount. The manifest hashes gate asset drift, and a focused test verifies provenance, the skill mapping, the files whitelist, and the client-asset sync. Connector official-package republish (patchSet + mirror) is deferred to the next base/republish batch; the skill-level connector icons are committed to source meanwhile. The data-insight bar-chart variant remains pending user confirmation and is not changed.

## Alternatives considered

Editing the shared base needle table was rejected: the bot scope selector and other base consumers read it, so the brand needles belong to the skill center alone. Giving the GitHub logo to the DSH git-workflow PR/release skills was rejected: it would overturn the 2026-12-10 git-gradient ruling; the GitHub brand asset stays available for github-named skills via the needle. Republishing the official connector packages in this batch was rejected as a heavy mirror/patchSet change beyond the icon batch; the brand needle already fixes the misjudgment without it.
# Agent Note: Bundle the dsh-official-plugin-artwork skill in the frontend-dev design skill pack

Status: implemented

English | [中文](2026-12-14-artwork-skill-frontend-dev-carrier.zh.md)

## Problem

The `dsh-official-plugin-artwork` skill — drawing and review guidance for official DeepSeek Harness plugin icons and feature previews — lives only in the repository's `.agents/skills`, so the skill center discovers it at project level through the workspace-root symlink, not as a release-shipped built-in. The user asked for it to join the skill center's "Built-in" list beside the design skills, so a personal or team edition carries it without depending on an internal repository checkout.

## Decision

The single carrier is `@sparkelf/dsh-frontend-dev` (`downstream/packages/plugins/frontend-dev-skills`), the established design-skill-pack bundled carrier that already ships `modern-web-guidance`, `extract-design-md`, and `design-md-spec`. The skill directory `skills/dsh-official-plugin-artwork/` (SKILL.md + `icon.svg` + `i18n/zh.json`) is the one authoritative home; no copy remains under `.agents/skills`. `src/index.ts` registers a fourth bundled provider (`source:'bundled'`, `BUNDLED_SKILL_RANK`, absolute `SKILL.path`) through the same `createSkillProviders`/`skillEntry` path as the other three, and the `files` whitelist ships `skills/dsh-official-plugin-artwork/SKILL.md`, `icon.svg`, and `i18n/*.json`. The skill-level `icon.svg` travels with the directory and outranks the package artwork and the skill center's semantic fallback.

The frontmatter carries a Chinese `summary` as the single source; the catalog entry and `i18n/zh.json` repeat it verbatim, and `tests/skill.test.ts` asserts the three agree. Because the skill ships outside the repository, its references to repository files are plain-text repo-root-relative paths and its cross-skill references name the owning skill plus ref (`dsh-doc` `references/artwork.md`, `dsh-client-ui-ux`, `record-browser-gif`) per the skill-authoring cross-skill convention, so the published artifact carries no dead repo-relative hyperlinks; the drawing rules stay owned by `dsh-doc`, not restated here. Inbound `docs/ui-design-review-cases.md` links point at the carrier path. The package version is `0.1.4`; the plus bundle edition dependency and `downstream/release-manifest.json` version/profileSpec carry `0.1.4`. `frontend-dev` is not a row in `images/workspace/context/profile-defaults/plugin-pins.json` (the DataOps image pin), so no pin row changes there.

## Alternatives considered

**`@deepseek-ai/dsh-client-ui-primitives`** owns the `plugin-artwork.tsx` component but is a base-scoped primitives library, not a Cordis plugin: it has no `apply`/`registerProvider` lifecycle to own a bundled skill registration, and it ships on the base release chain rather than the plus carrier chain. **`@sparkelf/dsh-client-ui-skill-center`** is a bundled carrier, but its domain is skill-management UI and its one bundled skill (`skill-authoring`) is a skill-authoring meta-skill; plugin-icon design fits the design skill pack better than the skill center. **Co-location with `dsh-doc` in `agent-preset`** was rejected: `agent-preset` registers no skill providers, so placing the directory there would not make the skill built-in without new wiring. **Workspace symlink or `customSkillDirs`** are local discovery mechanisms, not versioned edition-shipped artifacts, and `writeCapabilityPatch` overwrites profile patch entries.

## Consequences

Every edition that mounts `frontend-dev` (personal, team, intranet-team) lists `dsh-official-plugin-artwork` under "Built-in" with enable/disable, and built-in skills cannot be published or deleted. The skill is repository-development guidance: its plain-text repo paths resolve when an agent works in a DSH checkout, and the drawing rules remain owned by the `dsh-doc` skill's `references/artwork.md`. After a release promotion the workspace-root symlink to the former `.agents/skills` path is stale and `sync-harness-skills.sh --prune` clears it; the bundled provider supersedes project-level discovery for this skill.

## Verification

`tests/skill.test.ts` registers four bundled providers and asserts catalog/frontmatter/zh.json summary agreement, byte-for-byte document serving, trigger phrases, and the artwork resource set (SKILL.md + icon.svg + i18n); it imports the Host carrier entry and needs built workspace libs (CI builds them), like the other carrier suites. `verify-skills`, `verify-md-links`, `verify-translation-pairing`, and `verify-agent-note-format` pass. The :3091 isolated target's skill center lists `dsh-official-plugin-artwork` under Built-in with its rendered icon (evidence `/root/.dsh/evidence/artwork-skill-bundle/`).

## Related

- `downstream/packages/plugins/frontend-dev-skills/` carrier, `skills/dsh-official-plugin-artwork/`, `src/index.ts`, `tests/skill.test.ts`.
- Agent Note [cockpit-3d-generator skill carrier](2026-12-12-cockpit-3d-generator-skill-carrier.md) (the independent-carrier precedent that names frontend-dev).
- Agent Note [skill-authoring meta-skill](2026-12-10-skill-authoring-meta-skill.md) (the bundled-skill rules this carrier follows).
- `packages/preset/agent-preset/skills/dsh-doc/references/artwork.md` the drawing-rules owner.

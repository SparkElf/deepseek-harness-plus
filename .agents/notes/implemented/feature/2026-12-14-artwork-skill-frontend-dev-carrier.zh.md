# Agent Note: Bundle the dsh-official-plugin-artwork skill in the frontend-dev design skill pack

Status: implemented

[English](2026-12-14-artwork-skill-frontend-dev-carrier.md) | 中文

## Problem

`dsh-official-plugin-artwork` 技能——DeepSeek Harness 官方插件图标与功能预览图的绘制与评审指引——只存在于仓库的 `.agents/skills`，技能中心经工作区根软链在项目级发现它，而非随发行版内置。用户要求它进入技能中心「系统内置」列表、与设计技能并列，使个人版或团队版无需依赖内部仓库检出即可携带它。

## Decision

单一载体是 `@sparkelf/dsh-frontend-dev`（`downstream/packages/plugins/frontend-dev-skills`），即已内置 `modern-web-guidance`、`extract-design-md`、`design-md-spec` 的既有设计技能包 bundled 载体。技能目录 `skills/dsh-official-plugin-artwork/`（SKILL.md + `icon.svg` + `i18n/zh.json`）是唯一权威家；`.agents/skills` 下不留副本。`src/index.ts` 经与其余三个技能相同的 `createSkillProviders`/`skillEntry` 路径注册第四个 bundled provider（`source:'bundled'`、`BUNDLED_SKILL_RANK`、绝对 `SKILL.path`），`files` 白名单随包发行 `skills/dsh-official-plugin-artwork/SKILL.md`、`icon.svg` 与 `i18n/*.json`。技能级 `icon.svg` 随目录迁移，优先级高于包级 artwork 与技能中心语义回落。

frontmatter 携带中文 `summary` 作为单一来源；catalog 条目与 `i18n/zh.json` 逐字复述它，`tests/skill.test.ts` 断言三处一致。由于技能随包发行到仓库之外，它对仓库文件的引用采用纯文本仓库根相对路径，跨技能引用按 skill-authoring 约定指名 owning 技能加 ref（`dsh-doc` 的 `references/artwork.md`、`dsh-client-ui-ux`、`record-browser-gif`），使发布产物不含失效的仓库相对超链接；绘制规则仍归 `dsh-doc` 所有，不在此复述。入站 `docs/ui-design-review-cases.md` 链接指向载体路径。包版本为 `0.1.4`；plus bundle edition 依赖与 `downstream/release-manifest.json` 的 version/profileSpec 携带 `0.1.4`。`frontend-dev` 不是 `images/workspace/context/profile-defaults/plugin-pins.json`（DataOps 镜像 pin）中的行，故该处无 pin 行变更。

## Alternatives considered

**`@deepseek-ai/dsh-client-ui-primitives`** 拥有 `plugin-artwork.tsx` 组件，但它是 base scope 的基元库而非 Cordis 插件：没有 `apply`/`registerProvider` 生命周期来承载 bundled 技能注册，且走 base 发行链而非 plus 载体链。**`@sparkelf/dsh-client-ui-skill-center`** 是 bundled 载体，但其域是技能管理 UI，唯一内置技能（`skill-authoring`）是「造技能」元技能；插件图标设计契合设计技能包甚于技能中心。**与 `dsh-doc` 同置于 `agent-preset`** 被否决：`agent-preset` 不注册任何技能 provider，把目录放那里不会使技能内置，除非新增接线。**工作区软链或 `customSkillDirs`** 是本地发现机制，非随 edition 发行的版本化产物，且 `writeCapabilityPatch` 会整文件覆盖 profile patch 条目。

## Consequences

每个挂载 `frontend-dev` 的 edition（个人版、团队版、内网团队版）都在「系统内置」列出 `dsh-official-plugin-artwork`，可开关，内置技能不可上架/删除。该技能是仓库开发指引：其纯文本仓库路径在 agent 于 DSH 检出中工作时可解析，绘制规则仍归 `dsh-doc` 技能的 `references/artwork.md` 所有。发行版晋升后，工作区根指向旧 `.agents/skills` 路径的软链失效，由 `sync-harness-skills.sh --prune` 清理；bundled provider 取代该技能的项目级发现。

## Verification

`tests/skill.test.ts` 注册四个 bundled provider，断言 catalog/frontmatter/zh.json 的 summary 一致、逐字节文档服务、触发词，以及 artwork 资源集（SKILL.md + icon.svg + i18n）；它导入 Host 载体入口，需要已构建的工作区 lib（CI 构建），与其余载体套件一致。`verify-skills`、`verify-md-links`、`verify-translation-pairing`、`verify-agent-note-format` 通过。:3091 隔离靶机的技能中心在「系统内置」列出 `dsh-official-plugin-artwork` 并渲染其图标（证据 `/root/.dsh/evidence/artwork-skill-bundle/`）。

## Related

- `downstream/packages/plugins/frontend-dev-skills/` 载体、`skills/dsh-official-plugin-artwork/`、`src/index.ts`、`tests/skill.test.ts`。
- Agent Note [cockpit-3d-generator skill carrier](2026-12-12-cockpit-3d-generator-skill-carrier.zh.md)（指名 frontend-dev 的独立载体先例）。
- Agent Note [skill-authoring meta-skill](2026-12-10-skill-authoring-meta-skill.zh.md)（本载体遵循的 bundled 技能规则）。
- `packages/preset/agent-preset/skills/dsh-doc/references/artwork.md` 绘制规则 owning 者。

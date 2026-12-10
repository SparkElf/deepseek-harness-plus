# Agent Note: 技能中心随包发行 skill-authoring 元技能

Status: implemented

[English](2026-12-10-skill-authoring-meta-skill.md) | 中文

## 问题

从 npm 安装技能中心的 Plus 用户没有随发行版到达的技能编写权威：仓库的 `.agents/skills` 语料只经同步脚本进入工作区，技能中心包自身不携带任何内置技能。2026-12-10 的 per-skill 图标约定（技能级 `icon.svg` 优先于包级 artwork）与反复出现的粒度失败（参考碎片化、复制出的第二权威、描述针误命中图标 kind）没有一个随发行版旅行的可教学 owner。

## 决策

技能中心包把 `skills/skill-authoring/` 作为内置元技能发行：简洁的 `SKILL.md` 入口加五份正交参考（structure、authoring、collaboration、workflow、templates）、自己的 `icon.svg`、以及 `i18n/zh.json` 卡片翻译。`src/skills.ts` 按 officecli 与 frontend-dev-skills 载体模式经 `ctx.skills.registerProvider` 每技能注册一个 provider；catalog 的 description 与 summary 在注册时读取技能自己的 frontmatter，元数据因此只有一个来源。`get()` 服务移除 frontmatter 后的正文，与注册表 filesystem provider 契约一致。发布白名单增加 `skills/**`，`@deepseek-ai/dsh-skill` 成为 peer 依赖（`>=0.2.0-rc.2`）以承载运行时 `BUNDLED_SKILL_RANK` 导入。技能与 memory、word 载体一样以 zh-only 为权威；技能语料保持在文档双语配对范围之外。workflow 参考的发布节教授构建新鲜度规则（无 prepack 包先 `tsc-compat -b` 刷新 lib/types 再 tsdown，发布前 grep 产物关键符号并核对 tarball 清单）；templates 参考的反例 8 记录陈旧构建发布实例（alpha.149）。

## 考虑过的替代方案

**仅放仓库技能。** 把元技能留在 `.agents/skills` 服务开发者，但永远到不了 npm 用户，而任务要求的正是那份发行。

**独立载体包。** frontend-dev-skills 式的包隔离载体，但为一个技能增加一个包、一条 edition pin 与一条发布链，而它天然的 UI owner 就是技能中心本身。

**硬编码 catalog 常量。** 在 `src/skills.ts` 复述 description 与 summary 并配一致性测试是 frontend-dev 的模式；注册时读 frontmatter 彻底消除重复权威，而这正是本技能教授的原则。

## 后果

- 本包现在贡献一个可被模型调用的技能：其 catalog 描述进入技能目录，README 的模型体验与 KV Cache 节陈述其成本（调用前只占一行目录）。
- 常设门禁（`verify-skills.mjs`、`verify-md-links`、双语配对）不扫描包内 `skills/` 目录；载体 spec 与对技能 Markdown 定向跑 `findViolations` 承担该校验，workflow 参考教授这一缺口。
- 技能中心自己的 `src/index.ts` apply 增加 provider 注册循环；per-skill 图标的 host 改动改的是 list 路由，两处改动合并不重叠。
- master 上已提交的 `.agents/skills/catalog.json` 陈旧（记录 30 个技能而实际 41 个）；本改动不碰该基线漂移。

## 验证

`tests/skill-carrier.spec.ts`（5 测试）与 `tests/host-routes.spec.ts`（21 测试）在 light 资源闸下通过。`generate-typert` 之后 `tsc-compat -b packages/plus/ui-skill-center/tsconfig.json` 干净；`tsdown` 构建 `lib/index.js` 与 `lib/client.js`，两者均过 `node --check`。定向 `verify-md-links` `findViolations` 覆盖全部 6 个技能 Markdown 文件；README 双语对经 `verify-translation-pairing --write` 重录。

## 相关

- 本技能教授的 per-skill 图标约定由同包的并行 `feat/per-skill-icon-gradient` 改动在 list 路由实现。
- [dsh-skill-discovery-links](../../../skills/dsh-skill-discovery-links/SKILL.md) 拥有 workflow 参考链接的扫描根与可见性排查。

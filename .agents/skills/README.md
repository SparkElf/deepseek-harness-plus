# DSH Skills

SparkElf 维护的 DeepSeek Harness 技能集合，随 `deepseek-harness-plus` monorepo 一起维护。

技能正文位于 `.agents/skills/<skill-name>/SKILL.md`，随附脚本、模板和资源与对应技能放在同一目录。当前收录 31 个技能。

## 索引与校验

`catalog.json` 是由 `scripts/verify-skills.mjs` 生成并校验的技能索引。修改技能后运行：

```bash
node scripts/verify-skills.mjs
```

该命令检查目录名、`SKILL.md`、YAML frontmatter 的 `name`/`description`，并重写 `catalog.json`。

## 使用

把仓库作为工作区根目录打开时，技能中心会自动发现 `.agents/skills` 下的技能。若在别的 DataOps 工作区中使用，可用 `scripts/sync-harness-skills.sh` 把这里的技能软链到该工作区根目录的 `.agents/skills`；不要在 profile 的 `customSkillDirs` 里配置替代路径。

## 边界

技能文档不是 Cordis 插件，不新增 Host/Client 注册，也不发布 npm 包。`external-skills.json` 记录环境级安装、未纳入本仓库的技能及其来源。

本目录的内容于 2026-11-29 从 `SparkElf/dsh-skills` 迁入；该仓库已归档，历史仍在 GitHub。
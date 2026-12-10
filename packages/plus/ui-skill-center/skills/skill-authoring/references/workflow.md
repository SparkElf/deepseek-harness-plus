# 生成流程：需求 → 骨架 → 入口 → 参考 → 绑定 → 图标 → 验证 → 发布

端到端做一个技能的唯一流程权威。每步的规范细节链接到对应参考，不在这里复述。重负载命令一律经 `/root/.dsh/serial-heavy.sh` 分档执行（--light：focused 单测/单包 typecheck/doc 校验；--medium：单包 tsdown/build）。

## 1. 需求澄清与落点决策

- 问清：技能服务什么任务、什么角色/阶段、用户会说什么话触发它、要不要门控工具组。
- 定落点（见 [structure.md](structure.md) 落点节）：
  - 仓库开发规范技能 → `.agents/skills/<name>/`（随仓库提交，靠同步脚本进工作区根）；
  - **随包发行给最终用户** → owning 包 `skills/<name>/` + 载体注册 + files 白名单（万相用户/其他 DSH 用户装包即得）；
  - 本机个人技能 → `$DSH_HOME/skills/<name>/`。
- 归属哪个包按 `dsh-plugin-ownership-and-distribution` 决策；技能中心包（ui-skill-center）承载技能编写类元技能，业务技能跟业务工具包走（officecli 带 word/excel/pptx，knowledge-base 带 memory）。

## 2. 目录骨架

```bash
mkdir -p <落点>/<skill-name>/references
```

名字 kebab-case（`^[a-z0-9]+(?:-[a-z0-9]+)*$`），先想好再建——改名要同步 frontmatter、载体目录、白名单、所有入链。

## 3. SKILL.md（frontmatter + 简洁入口）

用 [templates.md](templates.md) 的骨架：frontmatter（name/description 必填，summary/sections 按需）+ 入口正文（定位一句话、什么时候用、按任务选参考的路由表、硬规则摘要、相关技能）。写法判据见 [authoring.md](authoring.md)。

## 4. references（正交拆分）

一个 reference = 一个角色/一个流程阶段/一个工具组；粒度用 [authoring.md](authoring.md) 的信号判据复查（过细合并、过粗拆分）。每份参考直接从 SKILL.md 一跳链接，不造深参考链。

## 5. sections 工具绑定（仅门控技能）

技能门控了写操作/平台工具组才声明 `sections`（ref + tools），机制与非法后果见 [structure.md](structure.md)。只用通用 read/write/bash 的技能跳过这步。声明后必须验证：加载技能不解锁、读对应 ref 才解锁。

## 6. icon.svg + i18n

- 画技能自己的 `icon.svg`（规范与审美裁定见 [structure.md](structure.md)）：36×36 viewBox、自包含、渐变 ID 唯一、文字用 path、透明底无 tile、≤256 KiB。
- 需要中文卡片标题时写 `i18n/zh.json`（title + description，不带 summary）。
- 包落点：**files 白名单加 `skills/**`**（覆盖 references 与 icon.svg）。

## 7. 载体接线（仅随包发行）

按 [structure.md](structure.md) 载体节与 [templates.md](templates.md) 模板：`src/skills.ts` 的 `createSkillProviders()` + `apply` 里 `ctx.skills.registerProvider`；catalog description/summary 复述 frontmatter；`path`/`resourceBase` 指向包内技能目录。改包源码必须 bump 版本号（同包多工先互发消息对齐 bump 顺序，避免同版本号互踩）。

## 8. 验证（先验证再发布）

**门禁语料现状（实测）**：仓库常设门禁的语料是 `.agents/skills` 与文档树，**不含包内 `skills/` 目录**——随包技能要自己补 focused 校验，不能只跑常设门禁就宣布绿。

仓库技能（`.agents/skills` 落点）：

```bash
node scripts/verify-skills.mjs                      # frontmatter/kebab 校验 + 重写 catalog.json
pnpm run verify-skill-invocation-metadata           # agents/openai.yaml 跨产品 invocation 对齐
pnpm run verify-md-links                            # 语料含 .agents/skills/**/*.md
pnpm run test:docs                                  # doc-quick 综合（pairing/links/README/budgets/skill metadata）
```

随包技能（bundled 落点）focused 校验：

- **载体测试**（包 tests/ 下，模式见 frontend-dev-skills `tests/skill.test.ts`）：provider 注册成功、catalog description/summary == frontmatter、正文逐字节 served、参考资源集完整、icon.svg 存在且 ≤256 KiB、files 白名单覆盖技能目录。
- **链接校验**：常设 verify-md-links 语料不含包内技能，用其导出函数定向跑：`tsx -e` 导入 `findViolations` 对技能目录每个 `.md` 逐一检查（目标存在 + 锚点可达）。
- **frontmatter 校验**：name kebab == 目录名、description 非空、sections ref 技能相对、invocation 键 kebab-case。
- **双语配对**：技能语料不在 `verify-translation-pairing` 范围（其语料是 README/notes/docs/python）；plus 内置技能以 zh-only 为权威（memory/word 先例），不要求 `.zh.md` 配对。但**改包 README 双语对**必须两侧行对齐并 `pnpm run verify-translation-pairing --write <pair>` 重录 sidecar。
- **构建与类型**：单包 typecheck（tsrs）+ 包内 `tsdown` 构建 + `node --check lib/index.js`（产物语法门）。

```bash
/root/.dsh/serial-heavy.sh --light -- pnpm exec vitest run packages/plus/<pkg>/tests/<focused>.spec.ts --maxWorkers=1
```

发现验证（不碰运行态时以载体测试 + 构建产物为证据；实机验收走 verify-kit 的技能中心面板脚本 `scripts/check-skill-center-panel.mjs`，URL/token 参数化）。

## 9. 发布与 pin（随包发行）

顺序（细节权威：`dsh-repo-release-pr` 技能）：

1. **bump**：包 package.json 版本 +1（alpha 序列）；同包多工协调顺序，后工 rebase 先工合入后的 master 再 bump。
2. **构建 + 发布**：`node scripts/release/plugins/publish-package.mjs --dir packages/plus/<pkg> --tag alpha [--dry-run]`——npm pack 产物即审查单元，校验 tarball 完整才 publish；registry 必须官方源（脚本处理），发布后 `npm view <pkg> version --registry https://registry.npmjs.org` 确认。

   **构建新鲜度（防陈旧包）**：无 prepack 的包（如 ui-skill-center）tsdown 的 host entry 是 `lib/types/index.js`（tsc 产物）——rebase/合并他人改动后必须先重跑 `tsc-compat -b <pkg>/tsconfig.json` 刷新 lib/types，再 tsdown，否则 bundle 打进旧源码。发布前对产物 grep 本次与依赖改动的关键符号（如 `readSkillIcon`）并核对 tarball 文件清单；版本号顺序正确不代表产物内容正确。publish-package.mjs 的 tarball 校验只证结构完整不证符号新鲜，ui-skill-center 的 prepublishOnly freshness gate（`packages/plus/ui-skill-center/scripts/assert-publish-freshness.mjs`）把该断言固化进发布门。
3. **pin**：`packages/bundle/plus/package.json` 的 `dshPlus.profile.dependencies` 里把该包版本指到新版（editions 的 packages 清单只列包名不带版本，核对三 edition 都含该包即可）。
4. **PR**：中文 commit、显式路径（禁 `git add -A`/`-am`）、不 force；master 服务端保护（PR + 加权批准 2 分 + 状态检查），作者不能自批；非平凡改动同 PR 带 Agent Note。
5. 合入后部署推进是**独立步骤**（镜像构建 → pin 守卫 → switch → 单次重启），不在本技能范围，走 `dsh-promote-deployment`；本技能到「npm 可装 + pin PR」为止，不碰运行态。

## 10. 收尾自查

- [ ] 目录名 == frontmatter name，kebab 合规
- [ ] description 触发词覆盖用户真实说法 + 不触发边界；summary 单一来源
- [ ] 入口简洁，参考正交、一跳直达，粒度信号复查过
- [ ] 跨技能引用是薄链接，没有第二权威
- [ ] sections（如有）声明后验证过解锁行为
- [ ] icon.svg 合规且 files 白名单覆盖；i18n 只带 title/description
- [ ] 载体测试绿 + 链接定向校验绿 + 构建产物 node --check 绿
- [ ] bump 顺序已协调；publish 确认；pin 更新；PR 带 Agent Note

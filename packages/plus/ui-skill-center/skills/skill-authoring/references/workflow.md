# 写一个技能的完整步骤

从零做一个技能的步骤：想清需求 → 建目录 → 写入口 → 写参考 → 绑工具 → 图标 → 验证 → 发布。这份文件是流程的唯一说明；每一步的细节链接到对应参考，不在这里重复。重型命令都通过 `/root/.dsh/serial-heavy.sh` 分档执行（`--light`：单个单测 / 单包类型检查 / 文档检查；`--medium`：单包 tsdown / 构建）。

## 1. 先问清需求，定好技能放哪里

- 先问清楚：这个技能解决什么任务、给什么角色或阶段用、用户会说什么话触发它、要不要绑定需要解锁的工具组。
- 再定放哪里（详细规则见 [structure.md](structure.md) 的「技能放在哪里、怎么被发现」）：
  - 仓库开发规范类技能 → 仓库里的 `.agents/skills/<name>/`（随仓库提交，再用同步脚本软链到工作区根）；
  - **随 npm 包发行给最终用户** → 所属包的 `skills/<name>/`，在包里注册 provider，`package.json` 的 `files` 加上 `skills/**`（用户装包就有）；
  - **本机个人用的技能**：
    - **个人版** → 默认放 `~/.agents/skills/<name>/`（Codex 等遵循 Agent Skills 标准的工具也能直接复用）；
    - **团队版（万相）** → 默认放部署方通过 `customSkillDirs` 配的持久卷目录（部署方为每个用户写 `customSkillDirs`，界面里 custom 分组显示「个人」），不是 `~/.agents/skills/`；
    - `~/.dsh/skills/<name>/`（即 `$DSH_HOME/skills`）只放 DSH 专属的技能；各目录不要放同名技能；
  - 只给某个工作区用 → `<工作区根>/.dsh/skills/<name>/`（技能中心显示「项目」）或 `<工作区根>/.agents/skills/<name>/`（显示「仓库」）。工作区根取自工作区注册表，不是终端当前目录。
- 归属哪个包按 `dsh-plugin-ownership-and-distribution` 判断；技能中心包（ui-skill-center）放技能编写类的元技能，业务技能跟着自己的业务工具包走（officecli 带 word/excel/pptx，knowledge-base 带 memory）。

## 2. 建目录

```bash
mkdir -p <技能要放的目录>/<skill-name>/references
```

名字用 kebab-case（`^[a-z0-9]+(?:-[a-z0-9]+)*$`），先想好再建；改名的话，frontmatter、注册技能的目录、`files` 白名单和所有链接都要跟着改。

## 3. 写 SKILL.md（frontmatter + 简短入口）

照着 [templates.md](templates.md) 的骨架写：frontmatter（`name`、`description` 必填，`summary`、`sections` 按需）+ 入口正文（一句话定位、什么时候用、按任务去哪份参考的表格、几条必须遵守的规则、相关技能）。写法要求见 [authoring.md](authoring.md)。

## 4. 写 references

怎么拆参考见 [authoring.md](authoring.md)：一个 reference 只负责一个角色、一个流程阶段或一个工具组，别切得太碎也别堆得太长。每份参考都直接从 SKILL.md 链接过去，不要做成一层套一层的深链接。

## 5. 用 sections 绑定工具组（只有需要时才做）

只有当技能里有不该一加载就全部解锁的工具组时才写 `sections`（ref + tools）。机制和写错的后果见 [structure.md](structure.md)。只用通用 read / write / bash 的技能跳过这一步。写了之后一定要验证：加载技能时不全部解锁，读到对应 ref 才解锁。

## 6. 画 icon.svg 并写 i18n

- 给技能画自己的 `icon.svg`（画法规范见 [structure.md](structure.md)）：36×36 viewBox、自包含、渐变 ID 唯一、文字转 path、透明底不要底板、不超过 256 KiB。
- 需要卡片中文标题时写 `i18n/zh.json`（`title` + `description`，不要放 `summary`）。
- 随包发行时：`package.json` 的 `files` 加上 `skills/**`（覆盖 references 和 icon.svg）。

## 7. 在包里注册技能（只随包发行时做）

照 [structure.md](structure.md) 的「随包发行」一节和 [templates.md](templates.md) 的模板：在 `src/skills.ts` 写 `createSkillProviders()`，在 `apply` 里调用 `ctx.skills.registerProvider`；catalog 里的 description / summary 照抄 frontmatter；`path` 和 `resourceBase` 指向包里的技能目录。改了包源码必须升版本号（同一个包多人一起改时，先互相商量好升版本的顺序，免得同一个版本号互相覆盖）。

## 8. 验证（先验证再发布）

**当前仓库自带检查的范围**：仓库里常设的检查只覆盖 `.agents/skills` 和文档目录，**不包含包内的 `skills/` 目录**。所以随包发行的技能要自己补上针对性检查，不能只跑一遍仓库检查就说没问题。

仓库里的技能（放在 `.agents/skills`）：

```bash
node scripts/verify-skills.mjs                      # 检查 frontmatter / kebab 命名并重写 catalog.json
pnpm run verify-skill-invocation-metadata           # 对齐 agents/openai.yaml 的跨产品 invocation 元数据
pnpm run verify-md-links                            # 检查 .agents/skills/**/*.md 里的链接
pnpm run test:docs                                  # 文档综合检查（双语配对 / 链接 / README / 字数 / 技能元数据）
```

随包发行的技能（bundled）针对性检查：

- **包内技能测试**（放在包 tests/ 下，可以参考 frontend-dev-skills 的 `tests/skill.test.ts`）：provider 注册成功、catalog 的 description / summary 和 frontmatter 一致、正文被原样送出（去掉 frontmatter）、参考文件齐全、icon.svg 存在且不超过 256 KiB、`package.json` 的 `files` 覆盖技能目录。
- **链接检查**：常设的 verify-md-links 不检查包内技能，可以导入它的 `findViolations` 对技能目录里每个 `.md` 单独跑一遍（目标文件存在、锚点可达）：用 `tsx -e` 导入函数后检查。
- **frontmatter 检查**：name 是 kebab-case 且等于目录名、description 非空、sections 的 ref 是技能内相对路径、invocation 键是 kebab-case。
- **双语配对**：技能文件不在 `verify-translation-pairing` 的检查范围里（它检查的是 README / notes / docs / python）；plus 内置技能只有中文是正常的（memory、word 都有先例），不要求配 `.zh.md`。但**如果改了包的 README 中英配对**，两边要保持行对齐，并跑 `pnpm run verify-translation-pairing --write <pair>` 重新记录配对信息。
- **构建和类型**：单包类型检查（tsrs）+ 包内 `tsdown` 构建 + `node --check lib/index.js`（检查产物语法）。

```bash
/root/.dsh/serial-heavy.sh --light -- pnpm exec vitest run packages/plus/<pkg>/tests/<focused>.spec.ts --maxWorkers=1
```

技能是否真的被发现（不碰正在运行的实例时，以包内技能测试和构建产物为证据；实机验收走 verify-kit 的技能中心面板脚本 `scripts/check-skill-center-panel.mjs`，URL 和 token 都作为参数传入）。

## 9. 发布并固定版本（随包发行）

顺序（详细做法看 `dsh-repo-release-pr` 技能）：

1. **升版本号**：包 package.json 的版本加 1（alpha 序列）；同一个包多人改时协调顺序，后做的人先 rebase 到先做的人合入后的 master 再升版本号。
2. **构建并发布**：`node scripts/release/plugins/publish-package.mjs --dir packages/plus/<pkg> --tag alpha [--dry-run]`。以 `npm pack` 出来的产物作为检查对象，确认 tarball 完整再 publish；npm 源必须是官方源（脚本会处理），发布后用 `npm view <pkg> version --registry https://registry.npmjs.org` 确认。

   **确认产物是新的（防止发出旧代码）**：没有 prepack 的包（例如 ui-skill-center）在 tsdown 时，host 入口是 `lib/types/index.js`（tsc 的产物）。rebase 或合入别人的改动后，必须先重跑 `tsc-compat -b <pkg>/tsconfig.json` 刷新 `lib/types`，再跑 tsdown，否则打包进去的是旧源码。发布前在产物里搜索这次改动和依赖改动的关键符号（例如 `readSkillIcon`），再核对 tarball 的文件清单；版本号对不代表内容新。`publish-package.mjs` 的 tarball 检查只保证文件结构完整，不保证符号是新代码；ui-skill-center 的 prepublishOnly 新鲜度门禁（`packages/plus/ui-skill-center/scripts/assert-publish-freshness.mjs`）把这个检查固定在了发布前。
3. **固定版本**：在 `packages/bundle/plus/package.json` 的 `dshPlus.profile.dependencies` 里把该包的版本指到新版（editions 的 packages 清单只列包名不带版本，确认三个 edition 都包含这个包即可）。
4. **提 PR**：中文 commit、明确列出路径（不要 `git add -A` / `-am`）、不要 force；master 有服务端保护（需要 PR + 加权批准 2 分 + 状态检查通过），作者不能自己批准；非小改动要在同一个 PR 里带上 Agent Note。
5. 合入之后的部署推进是**单独一步**（构建镜像 → 版本固定检查 → switch → 重启一次），不在本技能范围内，按 `dsh-promote-deployment` 做；本技能到「npm 上能装 + 更新版本的 PR」为止，不碰正在运行的实例。

## 10. 收尾检查清单

- [ ] 目录名等于 frontmatter 的 name，kebab-case 合规
- [ ] description 覆盖用户真实说法 + 什么时候不用；summary 只写在一处
- [ ] 入口简短，参考文件各管一件事、从入口直接链接，检查过粒度是否合适
- [ ] 跨技能引用只写说明和链接，没有复制第二份规则
- [ ] sections（如果写了）验证过解锁行为
- [ ] icon.svg 合规且 `files` 覆盖它；i18n 只有 title/description
- [ ] 包内技能测试通过 + 定向链接检查通过 + 构建产物 `node --check` 通过
- [ ] 升版本号顺序协调过；发布确认过；版本固定更新过；PR 带上 Agent Note
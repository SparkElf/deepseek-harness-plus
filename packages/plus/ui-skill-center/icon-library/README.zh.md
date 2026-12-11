# 技能 icon 库

[English](README.md) | 中文

技能中心自有的 icon 库：每个品牌 logo 与原创渐变技能 icon 的权威来源，逐资产记录来源与许可证。它随 `@sparkelf/dsh-client-ui-skill-center` 发布（`icon-library/**` 的 `files` 条目），消费方无需仓库即可读取资产并核验其来源。

## 三个层级

1. **官方文件 icon**——来自 `ui-primitives` `FileTypeIcon` 的文档/代码徽标（excel、word、pdf、ppt、markdown、html、typescript、javascript、code）。不存于本库；由共享解析器绘制。
2. **品牌 logo**（`brands/`）——技能集成或操作的产品。收集自第一方连接器 SVG、simple-icons（CC0）、LobeHub lobe-icons（MIT）、共享渐变画作与 ego lite 厂商标记。客户端在任何描述 needle 之前先按品牌 needle 渲染它们（`src/client/skill-brand.ts`），连接器技能因此不会被误认成文档徽标。
3. **原创渐变**（`gradients/`）——我们的绘画语言：透明底上填充、圆角、多段渐变的图形主体，无外层 tile 或背景块，每个技能佩戴其语义色相。相关技能共享主题、以调色板区分。已合入 master 的 icon 原样复用，不重绘。

每个资产的 viewBox 等于其可见内容边界（含 stroke 与圆帽），因此技能中心 contain 适配进文件文档基准盒时至少触一条基准边，而不显得是缩小的文件 icon。office 文档三件（excel/word/pptx）裁到同一文档内容盒：其在基准盒下的渲染尺寸保持用户批准的宽高不变。品牌裁剪只去掉 viewBox 空边距；几何与颜色保持记录原样。`tests/icon-library.spec.ts` 以冻结 viewBox 期望守住该规则。

## 解析顺序

技能行按此顺序解析 icon：随附的技能/包画作（指令文件旁的 `icon.svg`，其次所属包 icon）→ 品牌 needle logo → git-workflow 覆盖 → 共享语义标记。从本库放置的每技能 `icon.svg` 即随附画作；品牌 needle 与语义标记是回退。

## 文件

- `manifest.json`——每个资产的 `source`、`url`、`license`、`brand`、`skills` 映射、`sha256` 与 `bytes`，外加商标政策与来源描述。
- `brands/*.svg`、`gradients/*.svg`——已提交资产（manifest 哈希与之匹配）。
- `subjects.mjs`——渐变主题模板、色相族与技能→主题规划。
- `build-icons.mjs`——从记录的来源重新生成资产与 manifest；`--sync` 把它们复制到消费技能目录与 `src/client/assets/brands/`；`--check` 只校验已提交文件仍匹配，不写入。

## 商标政策

品牌 logo 是其所有者的商标。它们仅以**指示性使用**（nominative fair use）标识技能集成或操作的产品，不暗示任何背书。记录的许可证覆盖 SVG 画作/来源（CC0、MIT 或第一方仓库许可证）；商标权仍归品牌所有者。单色品牌标记（GitHub、WeChat、ego lite）重新着色为主题中性色或官方品牌色，使其在浅色与深色主题下都可见；每次此类改编都记录在 manifest 中。

## 放置

本库位于技能中心包内（包自有、随包发布），不在归档插件仓库或外部第三方仓库。LobeHub 采集的资产带着记录的 MIT 来源进入本库。每技能 `icon.svg` 副本放在各技能指令文件旁：包技能经其 `files` 白名单随包发布；monorepo `.agents/skills` 副本经 `scripts/sync-harness-skills.sh` 到达工作区；dataops 仓库与用户级技能在本地放置（那些提交由其各自仓库拥有）。

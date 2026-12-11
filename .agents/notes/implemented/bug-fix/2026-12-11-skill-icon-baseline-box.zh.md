# Agent Note: 技能图标 contain 适配进文件文档基准盒

Status: implemented

[English](2026-12-11-skill-icon-baseline-box.md) | 中文

## Problem

技能中心内置网格混着两种图标几何。office 文档标记（excel / word / pptx，以及共享 `FileTypeIcon` 的文档本体）在 28 单位 viewBox 里画 x 1.60913–26.3909、满高的文档 path，因此 40px 行边长下可见glyph 为 35.40×40。其余标记 —— served 的 `icon.svg` artwork、品牌 logo、语义渐变 logo —— 把本体画进 40×40 方盒，而 viewBox 自带空边距（data-dashboard 瓷砖每边留 36 中的 5；语义 book 留 128 中的 14），于是可见glyph 双维同时缩（实测瓷砖 28.89×28.89、genui 气泡 24.44×21.67）。用户裁定文件文档的宽高满意，要求其余图标宽高都不超过它、且至少一维相等，使任何行都不显得是等比例缩小的文件图标。

## Decision

- `SkillFileIcon` 把每个标记本体 contain 适配进文件文档基准盒：宽 = 边长 × (26.3909 − 1.60913) / 28，高 = 边长。served artwork 与品牌图在该盒上保持 `object-fit: contain`；语义 logo SVG 以该盒为 width/height、默认 `xMidYMid meet`；`FileTypeIcon` 保持请求边长，因其文档本体已恰好填满基准盒。透明底 span 保持方边长，行布局、中心与详情头比例不变。
- 每个图标资产 owner 把 viewBox 裁到可见内容边界（含 stroke 与圆帽）：`ui-primitives` 的语义 logo 表、`icon-library` 的渐变 subject 模板与品牌归一器（经 `build-icons.mjs` 再生、manifest SHA-256 重登记）、reuse 源技能/包图标、以及 library 外两个包图标（genui、proactive-agent）。边界来自逐资产渲染后的 canvas alpha 扫描；contain 放大倍率超过 2 的 kind 用解析精确边界，使残余触边间隙小于半像素。品牌几何与颜色不动 —— 裁剪只去掉 viewBox 空边距。library 归属与解析序仍归 [icon library 与品牌针 note](../feature/2026-12-10-skill-icon-library-brand-needle.zh.md) 与 [逐技能渐变优先 note](../feature/2026-12-10-per-skill-icon-gradient-priority.zh.md)；本 note 在其上叠加几何规则。
- office 文档三件（excel / word / pptx）裁到同一文档内容盒（x 1.60913–26.3909、满高）：方 viewBox contain 进基准盒会 letterbox 文档、移动用户批准的锚，故三件带 tight 内容 viewBox，其在基准盒下渲染尺寸保持边长 40 时 35.40×40。`icon-library.spec.ts` 与 `semantic-file-icon.client.spec.tsx` 以冻结 viewBox 期望守住裁剪不变量，供后续资产编辑对照。

## Alternatives considered

**逐 kind 目测调盒尺寸。** 否决：重新引入裁定要消除的混合几何，且每资产需一个新常量；一个基准盒加 contain 覆盖所有宽高比。

**运行时检测内边距并补偿。** 否决：渲染器不栅格化就无法知道任意 SVG 的内容边界；资产 owner 知道自己的几何，裁剪应落在资产与其生成器里。

**把 office 文档也裁成方边长。** 否决：用户明确批准当前文件图标宽高；改动它会移动其余图标赖以测量的锚。

**只归一内置 11 行的资产。** 否决：基准盒作用于技能中心全部行，其他组里带内边距的资产会显得比改前更缩；因此裁剪落在每个资产 owner（整张语义表、整个 library），而非逐可见行。

## Consequences

技能中心每个渲染行在双主题下都满足 w ≤ W、h ≤ H 且 (w = W 或 h = H)（相对实测文件文档基准）；before 表记录内置 11 行中 8 行违触边条件。bot 范围选择器保持方底并读取裁剪后的语义表，其 logo 获得触边而布局不变。本地 workspace/用户技能根的 icon 放置刻意不在本改动热放置，随正规发布批刷新；已提交的包与 monorepo `.agents/skills` 副本已放置。不 bump 不 publish：修复随下一发布/镜像批到达。

## Verification

隔离 :3091 载体（plus profile、worktree 构建）以 canvas alpha 扫描逐行实测改前改后可见glyph：`tests/skill-icon-size-3091-verify.mjs` 把行表、资产内容边界表与 console 错误扫描写入本地证据归档。focused spec 覆盖基准盒契约、冻结 tight viewBox、manifest/放置完整性；`build-icons.mjs --check` 与 `verify-package-meta` 门禁再生资产。载体方法论：server 模块表对 feature dynamic client 行与 bundled 技能文件从 profile 安装解析（仅 immediately 行走 boot tree），故隔离验收把 publish 等价产物——6 处 icon.svg 副本加 skill-center 现建 client bundle 与 assets（均在包 files 白名单内）——仅覆写进隔离 profile 安装；live profile/store/部署零触碰。

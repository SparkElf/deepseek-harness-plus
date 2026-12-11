# dsh-genui 产品站

[English](README.md) | 中文

[`dsh-genui`](https://github.com/omdsh-dev/dsh-genui) 的营销/产品站——一个把模型回复变成真实界面的 DeepSeek Harness 插件。

**论点：页面是画框，组件是 artwork。** 本页每个 demo 都由插件的**真实独立渲染器**渲染（`lib/assets/standalone-runtime.js` 经 `window.__GenuiStandalone__.mount`），而非截图或仿制品。站点 chrome 保持单色；所有色彩来自真实组件。

方向：**「Answer → Interface」**——电影感深色、编辑式克制、一个标志性节拍：一个朴素答案变成活界面。中文优先，带英文切换。

## 这里有什么

```
index.html                  the page (single document, zh authored inline)
assets/css/                 base (tokens/type/atmosphere) · shell (nav/footer) · hero · sections
assets/js/site.js           nav, reveal, language, hero morph orchestration, copy buttons
assets/js/genui.js          page ↔ bridge integration: hero, surfaces, playground, atlas, locale
assets/js/genui-bridge.js   renderer loader/mount bridge (window.GenuiBridge)
assets/i18n/en.json         English dictionary (zh is the authored HTML)
assets/fonts/               self-hosted Geist Sans/Mono + Instrument Serif (latin subsets)
assets/img/                 real repo media, vendored: demo.mp4, showcase stills, posters, og
assets/genui/               GENERATED — renderer, engines, theme.css, artifacts.json (gitignored)
content/specs/              84 dsh-ui specs: hero, surfaces, presets, showcases, 60 atlas specimens
content/copy.*.json         bilingual copy deck (zh reference + en source)
content/components.json     the 60-node inventory the atlas filter/labels use
content/facts.md            every number on the page with the file:line that proves it
proto/                      bridge proof harness (BRIDGE.md + screenshots) — not part of the page
scripts/build-site.mjs      validates specs, vendors the renderer, emits artifacts.json + theme.css
scripts/verify-harness.cjs  37-check end-to-end proof in WebKit
```

## 构建

需要插件 checkout（兄弟仓库）及其 `tsx`：

```bash
# validate every spec + vendor runtime/engines + write artifacts.json and theme.css
/Users/<you>/projects/dsh-genui/node_modules/.bin/tsx scripts/build-site.mjs

# validation only, writes nothing (CI gate / spec loop)
/Users/<you>/projects/dsh-genui/node_modules/.bin/tsx scripts/build-site.mjs --check
```

用 `DSH_GENUI_REPO=/path/to/dsh-genui` 覆盖插件位置。

预览：

```bash
node scripts/serve.cjs . 8902
# → http://127.0.0.1:8902/
```

（`python3 -m http.server` 也可浏览，但在沙箱环境可能丢弃大并发响应——运行 `scripts/verify-harness.cjs` 时用 Node 服务器。）

插件必须先构建（插件仓库 `pnpm build`），使 `lib/assets/standalone-runtime.js` 存在且与 `src/` 一致。CI 在调用 `build-site.mjs` 前自动做这件事。

## demo 如何工作

1. `content/specs/<id>.json` = `{ id, category, zh: GenuiSpec, en: GenuiSpec }`。
2. `build-site.mjs` 经插件自己的 `createGenuiArtifact` / `parseGenuiArtifact` 链校验它，计算所需引擎，并把按 locale 键控的 artifact 写入 `assets/genui/artifacts.json`。
3. `genui.js` 加载该 JSON，调 `GenuiBridge.mount(host, record, { locale })`；桥只加载该 spec 需要的引擎（先引擎，后运行时）并挂载真实渲染器。
4. 重引擎（mermaid 3.3 MB、three 684 KB、maplibre 1.6 MB、echarts-full 1 MB）被延迟：atlas 卡片点击时渲染，精选组合滚动时渲染。
5. 语言切换用另一 locale 的 artifact 重挂每个活 handle。

## 规则

- 绝不提交 `assets/genui/**`（生成）或 `site/anthology.html`（CI 生成）。
- 绝不手编 `assets/genui/**`；运行构建。
- 绝不添加非真实渲染器产出的 demo。
- spec：`span` 不能为 1（渲染器钳到 ≥2）；单列 children 省略 `span`。
- 文案数字只来自 `content/facts.md`。`60` 节点类型与 `2,106` 测试已验证；可安装 npm release 是 `0.15.0`（repo main 更前——compat 卡如此说明）。
- 两个 locale 必须保持完整；`ui.copied`、`meta.title`、`meta.description` 也住在 deck。
- 保持初始 payload 小：HTML+CSS+站点 JS ≈ 40 KB gzip，字体 ≈ 140 KB，渲染器懒加载。

## 已知限制

- `assets/genui/` 下 vendored 渲染器是构建产物：陈旧本地 `lib/` 显示更少节点类型（CI 先重建）。站点在这些卡片上带说明优雅降级。
- 本地 atlas anthology 链接指向部署的 Pages URL。
- `file-tree` spec 触发上游 `analyzeGenuiPortability` 误报；站点构建精确过滤 `file`/`dir` 记录类型（记录在 `scripts/build-site.mjs`）。

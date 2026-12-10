# @sparkelf/dsh-frontend-dev

## 中文

DeepSeek Harness 的前端开发技能包。一个 Cordis 插件承载三个 bundled 技能，随包版本一起分发指南语料、提取脚本与格式规范，技能中心「系统内置」组可见、可开关，内置技能不可上架/删除。

### 三个技能

| 技能 | 用途 | 随包资源 |
|---|---|---|
| `modern-web-guidance` | HTML/CSS/客户端 JS 任务开始前先检索现代 Web 最佳实践：`npx -y modern-web-guidance@latest search/retrieve` 工作流；离线/无网络时回退到随包指南 | 上游 SKILL.md + 214 篇 guides（17 分类）+ 离线回退节（本包新增） |
| `extract-design-md` | 从前端源码（React/Vue/Svelte/Angular/纯 CSS）或线上 URL 提取设计系统，产出 `.stitch/DESIGN.md` | 上游 SKILL.md（改名/去 Stitch MCP 依赖）+ `scripts/extract-live-url.mjs` + 5 篇框架 references + 示例 DESIGN.md |
| `design-md-spec` | 编写/校验/对比/导出 DESIGN.md：token schema、章节顺序、`{token}` 引用、`@google/design.md` CLI（lint/diff/export/spec） | 本包 authored SKILL.md + 上游 `docs/spec.md` 原文 + `atmospheric-glass` 完整示例（DESIGN.md/design_tokens.json/tailwind.config.js/README.md） |

### 依赖与脚本披露

- 插件本体只依赖 Host 的 `skills` 服务（peer：`@deepseek-ai/cordis`、`@deepseek-ai/dsh-skill`），无浏览器半、无认证代码、无网络请求。
- `modern-web-guidance` 的 npx 工作流需要外网拉取 `modern-web-guidance` CLI；离线时用随包 guides，不联网。
- `extract-design-md` 的 **URL 模式**需要 `puppeteer`（本地无头 Chrome）。它**不是**本包依赖，也绝不装进用户项目：技能指引用临时目录安装、用完即删。源码模式零依赖。脚本已审计：仅接受 `http:`/`https:`，沙箱优先启动（仅沙箱失败时回退 `--no-sandbox`），必定关闭浏览器，颜色统一归一化为 `#rrggbb`；无第三方提取服务、无 API 密钥，唯一网络请求是本地浏览器对目标 URL 的页面自身请求。
- `design-md-spec` 的 CLI 工作流需要外网拉取 `@google/design.md`；规范原文与示例随包，离线可读可写文档。

### 所有权

插件拥有三个技能的注册（bundled provider，含技能中心详情所需的 `SKILL.path` 绝对路径契约）与随包资源。上游内容版权归各自作者（Apache-2.0，见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)）；本包的改动（离线回退节、extract 改名与交付段、design-md-spec 包装、i18n 中文、测试）在 notices 中逐项披露。

## English

The frontend development skill pack for DeepSeek Harness. One Cordis plugin carries three bundled skills so the guidance corpus, the extraction script, and the format spec are versioned together; the skill center lists them under "Built-in" with enable/disable, and built-in skills cannot be published or deleted.

### The three skills

| Skill | Purpose | Bundled resources |
|---|---|---|
| `modern-web-guidance` | Search modern web best practices before any HTML/CSS/client-side JS task: the `npx -y modern-web-guidance@latest search/retrieve` workflow, with a bundled-guides fallback when offline | Upstream SKILL.md + 214 guides (17 categories) + an offline-fallback section (packaging addition) |
| `extract-design-md` | Extract a design system from frontend source (React/Vue/Svelte/Angular/plain CSS) or a live URL into `.stitch/DESIGN.md` | Upstream SKILL.md (renamed, Stitch MCP dependency removed) + `scripts/extract-live-url.mjs` + 5 framework references + example DESIGN.md |
| `design-md-spec` | Author/lint/diff/export DESIGN.md: token schema, section order, `{token}` references, and the `@google/design.md` CLI | Authored SKILL.md + verbatim upstream `docs/spec.md` + the complete `atmospheric-glass` example (DESIGN.md/design_tokens.json/tailwind.config.js/README.md) |

### Dependencies and script disclosure

- The plugin itself only uses the Host `skills` service (peers: `@deepseek-ai/cordis`, `@deepseek-ai/dsh-skill`); no browser half, no authentication code, no network requests.
- The `modern-web-guidance` npx workflow needs outbound network to fetch the `modern-web-guidance` CLI; offline it uses the bundled guides without network.
- `extract-design-md`'s **live-URL mode** needs `puppeteer` (local headless Chrome). It is **not** a dependency of this package and is never installed into the user's project: the skill installs it in a temporary directory and removes it afterwards. Source-code mode needs nothing. The script is audited: `http:`/`https:` URLs only, sandbox-first launch (`--no-sandbox` fallback only when the sandboxed launch fails), always closes the browser, normalizes every color to `#rrggbb`; no third-party extraction service, no API key — the only network requests are the page's own, issued by the local browser to the target URL.
- The `design-md-spec` CLI workflow needs outbound network to fetch `@google/design.md`; the spec text and example ship with the package, so documents can be read and written offline.

### Ownership

The plugin owns the three skill registrations (bundled providers, including the absolute `SKILL.path` the skill center detail panel reads) and the bundled resources. Upstream content remains under its authors' copyright (Apache-2.0, see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)); every packaging adaptation (offline-fallback section, extract rename and delivery phase, the design-md-spec wrapper, Chinese i18n, tests) is disclosed there.
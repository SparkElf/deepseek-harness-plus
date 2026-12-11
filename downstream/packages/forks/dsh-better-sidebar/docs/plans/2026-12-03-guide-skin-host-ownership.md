# guide 皮肤所有权归还宿主（sparkelf.23）

日期：2026-12-03 · 状态：已落地 · 影响面：右栏 Start 页（native guide）视觉

## 决定

宿主右栏 guide（`[data-sidebar-right-guide]`，owner `@deepseek-ai/dsh-client-ui-sidebar-right`）的布局与皮肤**单一 owner 归宿主**；本插件不再持有任何跨命名空间的 guide 覆盖规则。Plus 侧的皮肤叠加（如 KB guide 皮肤）由 Plus 自己的皮肤层负责，不经过本插件的 CSS module。

## 背景

`sidebar.module.css` 曾有一段全局属性选择器覆盖块：把宿主 guide 改成 `repeat(auto-fill, minmax(96px, 120px))` 方卡网格、`aspect-ratio: 1/1`、隐藏 kbd 等。它绕过了 CSS Modules 的哈希命名空间，直接改写宿主标记：

- 宿主 guide 的自有排版（flex 列、380px entryCell）被整体替换，宿主升级 guide 标记后覆盖规则失配，留下半生效的布局（实测窄栏下退化成单列 120px、条目溢出滚动）。
- 皮肤职责双 owner：插件与 Plus 皮肤层同时改写同一块宿主 DOM，叠加顺序决定最终视觉，排障时无法定位责任层。

## 变更

- 删除 `src/client/sidebar.module.css` 中全部 `[data-sidebar-right-guide]` 覆盖块（含 terminal 卡片 chevron 特例）。
- 保留的规则只服务插件自己的全屏 Start 视图（复用宿主 entry data 属性、无 guide 祖先），全部带 `:not([data-sidebar-right-guide] *)` 排除守卫，不触碰宿主 guide 内的条目。
- 版本三处齐步到 `0.30.1-sparkelf.23`（package.json / dsh.plugin.json / SIDEBAR_SERVICE_VERSION），随 npm 发布固化，镜像 pin 同步抬到 sparkelf.23。

## 为什么还要发 sparkelf.23

sparkelf.22 的 `lib/client.js` 实际已不含宿主 guide 覆盖块，但该 tarball 的 `src/` 是旧源码（仍带覆盖块），且版本三处失步（package.json=.22 / dsh.plugin.json=.21 / SIDEBAR_SERVICE_VERSION=.21，`tests/service.spec.ts` 锁步红）。源码与产物不一致的包会让任何从源码重建的镜像/消费者回退到覆盖块。sparkelf.23 从已提交的修复源码完整重建，源码、产物、版本三者一致。

## 验证

- 发布包 `lib/client.js` 不含宿主 guide  takeover 选择器（`[data-sidebar-right-guide]{` / `[data-sidebar-right-guide]>` 均 0 处）；仅剩的 10 处 `data-sidebar-right-guide` 全部是 `:not([data-sidebar-right-guide] *)` 排除守卫。
- tarball 内 `src/client/sidebar.module.css` 与 `lib/client.js` 同源一致。
- 真实宿主（plus-128，base 0.2.3-alpha.3）只读实测：guide 条目注册与页签打开行为不受影响（注册走 `sidebarRightTabs` 服务，与皮肤无关）；Start 页跟随宿主 guide 自有排版。

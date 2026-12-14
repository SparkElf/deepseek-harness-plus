/* 驾驶舱地图引擎适配器：@arcgis/core 托管引擎（完整 ArcGIS Maps SDK for JavaScript，复杂交互档）。
   注册 CockpitUI._mapEngines.arcgis = { create(container, opts, util, conv) -> instance }，由 map-core.js 门面调度。
   依赖：先内联 map-core.js；vendored 包 vendor/@arcgis/core@5.2.13/（ESM + assets + node_modules 依赖闭包）。
   托管限制：@arcgis/core 是 ESM + assets，必须经 http(s) 服务加载，file:// 双击打开不可用（create 时直接抛错）。
   加载方式：create() 注入 scoped import map（解析 5.x ESM 的裸导入 tslib/luxon/calcite 等，
   映射到包内 node_modules/ 依赖闭包），补最小 process.env shim（lumina/calcite 求值期引用），
   再动态 import() 加载 Map/MapView/TileLayer/GraphicsLayer 等；
   esriConfig.assetsPath 指向包内 assets/，并显式注入 assets/esri/themes/light/main.css（5.x 不再自动注入主题 CSS）。
   basemap3D 且有 WebGL2 时用 SceneView，否则回退 MapView。
   5.x 分层语义：TileLayer 接 ArcGIS MapServer url（自读元数据）；通用 XYZ 模板用 WebTileLayer（opts.tileUrl）。
   注意：import map 需在首次模块解析前注入；本适配器在 create() 内同步注入后才 import()。
   若宿主页已加载过其他 ES 模块，需 Chrome 133+（多 import map 合并）；旧浏览器请把本脚本放在任何模块脚本之前。 */
;(function (UI) {
  'use strict';

  const DEFAULT_BASE = 'vendor/@arcgis/core@5.2.13/';

  // 裸导入 -> 包内相对路径（相对 arcgisBase）。由依赖闭包计算生成，勿手改。
  const IMPORT_MAP = {"@arcgis/lumina":"node_modules/@arcgis/lumina/dist/index.js","@arcgis/lumina/controllers":"node_modules/@arcgis/lumina/dist/controllers/index.js","@arcgis/toolkit/dom":"node_modules/@arcgis/toolkit/dist/dom.js","@arcgis/toolkit/error":"node_modules/@arcgis/toolkit/dist/error.js","@arcgis/toolkit/intl":"node_modules/@arcgis/toolkit/dist/intl.js","@arcgis/toolkit/intl/dom":"node_modules/@arcgis/toolkit/dist/intl/dom.js","@arcgis/toolkit/log":"node_modules/@arcgis/toolkit/dist/log.js","@arcgis/toolkit/promise":"node_modules/@arcgis/toolkit/dist/promise.js","@arcgis/toolkit/string":"node_modules/@arcgis/toolkit/dist/string.js","@esri/arcgis-html-sanitizer":"node_modules/@esri/arcgis-html-sanitizer/dist/esm/index.js","@esri/calcite-components/dist/components":"node_modules/@esri/calcite-components/dist/index.js","@esri/calcite-components/dist/components/calcite-accordion":"node_modules/@esri/calcite-components/dist/components/calcite-accordion/index.js","@esri/calcite-components/dist/components/calcite-accordion-item":"node_modules/@esri/calcite-components/dist/components/calcite-accordion-item/index.js","@esri/calcite-components/dist/components/calcite-action":"node_modules/@esri/calcite-components/dist/components/calcite-action/index.js","@esri/calcite-components/dist/components/calcite-action-bar":"node_modules/@esri/calcite-components/dist/components/calcite-action-bar/index.js","@esri/calcite-components/dist/components/calcite-action-group":"node_modules/@esri/calcite-components/dist/components/calcite-action-group/index.js","@esri/calcite-components/dist/components/calcite-action-menu":"node_modules/@esri/calcite-components/dist/components/calcite-action-menu/index.js","@esri/calcite-components/dist/components/calcite-action-pad":"node_modules/@esri/calcite-components/dist/components/calcite-action-pad/index.js","@esri/calcite-components/dist/components/calcite-alert":"node_modules/@esri/calcite-components/dist/components/calcite-alert/index.js","@esri/calcite-components/dist/components/calcite-autocomplete":"node_modules/@esri/calcite-components/dist/components/calcite-autocomplete/index.js","@esri/calcite-components/dist/components/calcite-autocomplete-item":"node_modules/@esri/calcite-components/dist/components/calcite-autocomplete-item/index.js","@esri/calcite-components/dist/components/calcite-autocomplete-item-group":"node_modules/@esri/calcite-components/dist/components/calcite-autocomplete-item-group/index.js","@esri/calcite-components/dist/components/calcite-avatar":"node_modules/@esri/calcite-components/dist/components/calcite-avatar/index.js","@esri/calcite-components/dist/components/calcite-block":"node_modules/@esri/calcite-components/dist/components/calcite-block/index.js","@esri/calcite-components/dist/components/calcite-block-group":"node_modules/@esri/calcite-components/dist/components/calcite-block-group/index.js","@esri/calcite-components/dist/components/calcite-block-section":"node_modules/@esri/calcite-components/dist/components/calcite-block-section/index.js","@esri/calcite-components/dist/components/calcite-button":"node_modules/@esri/calcite-components/dist/components/calcite-button/index.js","@esri/calcite-components/dist/components/calcite-card":"node_modules/@esri/calcite-components/dist/components/calcite-card/index.js","@esri/calcite-components/dist/components/calcite-card-group":"node_modules/@esri/calcite-components/dist/components/calcite-card-group/index.js","@esri/calcite-components/dist/components/calcite-carousel":"node_modules/@esri/calcite-components/dist/components/calcite-carousel/index.js","@esri/calcite-components/dist/components/calcite-carousel-item":"node_modules/@esri/calcite-components/dist/components/calcite-carousel-item/index.js","@esri/calcite-components/dist/components/calcite-checkbox":"node_modules/@esri/calcite-components/dist/components/calcite-checkbox/index.js","@esri/calcite-components/dist/components/calcite-chip":"node_modules/@esri/calcite-components/dist/components/calcite-chip/index.js","@esri/calcite-components/dist/components/calcite-chip-group":"node_modules/@esri/calcite-components/dist/components/calcite-chip-group/index.js","@esri/calcite-components/dist/components/calcite-color-picker":"node_modules/@esri/calcite-components/dist/components/calcite-color-picker/index.js","@esri/calcite-components/dist/components/calcite-color-picker-hex-input":"node_modules/@esri/calcite-components/dist/components/calcite-color-picker-hex-input/index.js","@esri/calcite-components/dist/components/calcite-color-picker-swatch":"node_modules/@esri/calcite-components/dist/components/calcite-color-picker-swatch/index.js","@esri/calcite-components/dist/components/calcite-combobox":"node_modules/@esri/calcite-components/dist/components/calcite-combobox/index.js","@esri/calcite-components/dist/components/calcite-combobox-item":"node_modules/@esri/calcite-components/dist/components/calcite-combobox-item/index.js","@esri/calcite-components/dist/components/calcite-combobox-item-group":"node_modules/@esri/calcite-components/dist/components/calcite-combobox-item-group/index.js","@esri/calcite-components/dist/components/calcite-date-picker":"node_modules/@esri/calcite-components/dist/components/calcite-date-picker/index.js","@esri/calcite-components/dist/components/calcite-date-picker-day":"node_modules/@esri/calcite-components/dist/components/calcite-date-picker-day/index.js","@esri/calcite-components/dist/components/calcite-date-picker-month":"node_modules/@esri/calcite-components/dist/components/calcite-date-picker-month/index.js","@esri/calcite-components/dist/components/calcite-date-picker-month-header":"node_modules/@esri/calcite-components/dist/components/calcite-date-picker-month-header/index.js","@esri/calcite-components/dist/components/calcite-dialog":"node_modules/@esri/calcite-components/dist/components/calcite-dialog/index.js","@esri/calcite-components/dist/components/calcite-dropdown":"node_modules/@esri/calcite-components/dist/components/calcite-dropdown/index.js","@esri/calcite-components/dist/components/calcite-dropdown-group":"node_modules/@esri/calcite-components/dist/components/calcite-dropdown-group/index.js","@esri/calcite-components/dist/components/calcite-dropdown-item":"node_modules/@esri/calcite-components/dist/components/calcite-dropdown-item/index.js","@esri/calcite-components/dist/components/calcite-fab":"node_modules/@esri/calcite-components/dist/components/calcite-fab/index.js","@esri/calcite-components/dist/components/calcite-filter":"node_modules/@esri/calcite-components/dist/components/calcite-filter/index.js","@esri/calcite-components/dist/components/calcite-flow":"node_modules/@esri/calcite-components/dist/components/calcite-flow/index.js","@esri/calcite-components/dist/components/calcite-flow-item":"node_modules/@esri/calcite-components/dist/components/calcite-flow-item/index.js","@esri/calcite-components/dist/components/calcite-focus-trap":"node_modules/@esri/calcite-components/dist/components/calcite-focus-trap/index.js","@esri/calcite-components/dist/components/calcite-graph":"node_modules/@esri/calcite-components/dist/components/calcite-graph/index.js","@esri/calcite-components/dist/components/calcite-handle":"node_modules/@esri/calcite-components/dist/components/calcite-handle/index.js","@esri/calcite-components/dist/components/calcite-icon":"node_modules/@esri/calcite-components/dist/components/calcite-icon/index.js","@esri/calcite-components/dist/components/calcite-inline-editable":"node_modules/@esri/calcite-components/dist/components/calcite-inline-editable/index.js","@esri/calcite-components/dist/components/calcite-input":"node_modules/@esri/calcite-components/dist/components/calcite-input/index.js","@esri/calcite-components/dist/components/calcite-input-date-picker":"node_modules/@esri/calcite-components/dist/components/calcite-input-date-picker/index.js","@esri/calcite-components/dist/components/calcite-input-message":"node_modules/@esri/calcite-components/dist/components/calcite-input-message/index.js","@esri/calcite-components/dist/components/calcite-input-number":"node_modules/@esri/calcite-components/dist/components/calcite-input-number/index.js","@esri/calcite-components/dist/components/calcite-input-text":"node_modules/@esri/calcite-components/dist/components/calcite-input-text/index.js","@esri/calcite-components/dist/components/calcite-input-time-picker":"node_modules/@esri/calcite-components/dist/components/calcite-input-time-picker/index.js","@esri/calcite-components/dist/components/calcite-input-time-zone":"node_modules/@esri/calcite-components/dist/components/calcite-input-time-zone/index.js","@esri/calcite-components/dist/components/calcite-label":"node_modules/@esri/calcite-components/dist/components/calcite-label/index.js","@esri/calcite-components/dist/components/calcite-link":"node_modules/@esri/calcite-components/dist/components/calcite-link/index.js","@esri/calcite-components/dist/components/calcite-list":"node_modules/@esri/calcite-components/dist/components/calcite-list/index.js","@esri/calcite-components/dist/components/calcite-list-item":"node_modules/@esri/calcite-components/dist/components/calcite-list-item/index.js","@esri/calcite-components/dist/components/calcite-list-item-group":"node_modules/@esri/calcite-components/dist/components/calcite-list-item-group/index.js","@esri/calcite-components/dist/components/calcite-loader":"node_modules/@esri/calcite-components/dist/components/calcite-loader/index.js","@esri/calcite-components/dist/components/calcite-menu":"node_modules/@esri/calcite-components/dist/components/calcite-menu/index.js","@esri/calcite-components/dist/components/calcite-menu-item":"node_modules/@esri/calcite-components/dist/components/calcite-menu-item/index.js","@esri/calcite-components/dist/components/calcite-meter":"node_modules/@esri/calcite-components/dist/components/calcite-meter/index.js","@esri/calcite-components/dist/components/calcite-navigation":"node_modules/@esri/calcite-components/dist/components/calcite-navigation/index.js","@esri/calcite-components/dist/components/calcite-navigation-logo":"node_modules/@esri/calcite-components/dist/components/calcite-navigation-logo/index.js","@esri/calcite-components/dist/components/calcite-navigation-user":"node_modules/@esri/calcite-components/dist/components/calcite-navigation-user/index.js","@esri/calcite-components/dist/components/calcite-notice":"node_modules/@esri/calcite-components/dist/components/calcite-notice/index.js","@esri/calcite-components/dist/components/calcite-option":"node_modules/@esri/calcite-components/dist/components/calcite-option/index.js","@esri/calcite-components/dist/components/calcite-option-group":"node_modules/@esri/calcite-components/dist/components/calcite-option-group/index.js","@esri/calcite-components/dist/components/calcite-pagination":"node_modules/@esri/calcite-components/dist/components/calcite-pagination/index.js","@esri/calcite-components/dist/components/calcite-panel":"node_modules/@esri/calcite-components/dist/components/calcite-panel/index.js","@esri/calcite-components/dist/components/calcite-popover":"node_modules/@esri/calcite-components/dist/components/calcite-popover/index.js","@esri/calcite-components/dist/components/calcite-progress":"node_modules/@esri/calcite-components/dist/components/calcite-progress/index.js","@esri/calcite-components/dist/components/calcite-radio-button":"node_modules/@esri/calcite-components/dist/components/calcite-radio-button/index.js","@esri/calcite-components/dist/components/calcite-radio-button-group":"node_modules/@esri/calcite-components/dist/components/calcite-radio-button-group/index.js","@esri/calcite-components/dist/components/calcite-rating":"node_modules/@esri/calcite-components/dist/components/calcite-rating/index.js","@esri/calcite-components/dist/components/calcite-scrim":"node_modules/@esri/calcite-components/dist/components/calcite-scrim/index.js","@esri/calcite-components/dist/components/calcite-segmented-control":"node_modules/@esri/calcite-components/dist/components/calcite-segmented-control/index.js","@esri/calcite-components/dist/components/calcite-segmented-control-item":"node_modules/@esri/calcite-components/dist/components/calcite-segmented-control-item/index.js","@esri/calcite-components/dist/components/calcite-select":"node_modules/@esri/calcite-components/dist/components/calcite-select/index.js","@esri/calcite-components/dist/components/calcite-sheet":"node_modules/@esri/calcite-components/dist/components/calcite-sheet/index.js","@esri/calcite-components/dist/components/calcite-shell":"node_modules/@esri/calcite-components/dist/components/calcite-shell/index.js","@esri/calcite-components/dist/components/calcite-shell-panel":"node_modules/@esri/calcite-components/dist/components/calcite-shell-panel/index.js","@esri/calcite-components/dist/components/calcite-slider":"node_modules/@esri/calcite-components/dist/components/calcite-slider/index.js","@esri/calcite-components/dist/components/calcite-sort-handle":"node_modules/@esri/calcite-components/dist/components/calcite-sort-handle/index.js","@esri/calcite-components/dist/components/calcite-sortable-list":"node_modules/@esri/calcite-components/dist/components/calcite-sortable-list/index.js","@esri/calcite-components/dist/components/calcite-split-button":"node_modules/@esri/calcite-components/dist/components/calcite-split-button/index.js","@esri/calcite-components/dist/components/calcite-stack":"node_modules/@esri/calcite-components/dist/components/calcite-stack/index.js","@esri/calcite-components/dist/components/calcite-stepper":"node_modules/@esri/calcite-components/dist/components/calcite-stepper/index.js","@esri/calcite-components/dist/components/calcite-stepper-item":"node_modules/@esri/calcite-components/dist/components/calcite-stepper-item/index.js","@esri/calcite-components/dist/components/calcite-swatch":"node_modules/@esri/calcite-components/dist/components/calcite-swatch/index.js","@esri/calcite-components/dist/components/calcite-swatch-group":"node_modules/@esri/calcite-components/dist/components/calcite-swatch-group/index.js","@esri/calcite-components/dist/components/calcite-switch":"node_modules/@esri/calcite-components/dist/components/calcite-switch/index.js","@esri/calcite-components/dist/components/calcite-tab":"node_modules/@esri/calcite-components/dist/components/calcite-tab/index.js","@esri/calcite-components/dist/components/calcite-tab-nav":"node_modules/@esri/calcite-components/dist/components/calcite-tab-nav/index.js","@esri/calcite-components/dist/components/calcite-tab-title":"node_modules/@esri/calcite-components/dist/components/calcite-tab-title/index.js","@esri/calcite-components/dist/components/calcite-table":"node_modules/@esri/calcite-components/dist/components/calcite-table/index.js","@esri/calcite-components/dist/components/calcite-table-cell":"node_modules/@esri/calcite-components/dist/components/calcite-table-cell/index.js","@esri/calcite-components/dist/components/calcite-table-header":"node_modules/@esri/calcite-components/dist/components/calcite-table-header/index.js","@esri/calcite-components/dist/components/calcite-table-row":"node_modules/@esri/calcite-components/dist/components/calcite-table-row/index.js","@esri/calcite-components/dist/components/calcite-tabs":"node_modules/@esri/calcite-components/dist/components/calcite-tabs/index.js","@esri/calcite-components/dist/components/calcite-text":"node_modules/@esri/calcite-components/dist/components/calcite-text/index.js","@esri/calcite-components/dist/components/calcite-text-area":"node_modules/@esri/calcite-components/dist/components/calcite-text-area/index.js","@esri/calcite-components/dist/components/calcite-tile":"node_modules/@esri/calcite-components/dist/components/calcite-tile/index.js","@esri/calcite-components/dist/components/calcite-tile-group":"node_modules/@esri/calcite-components/dist/components/calcite-tile-group/index.js","@esri/calcite-components/dist/components/calcite-time-picker":"node_modules/@esri/calcite-components/dist/components/calcite-time-picker/index.js","@esri/calcite-components/dist/components/calcite-tooltip":"node_modules/@esri/calcite-components/dist/components/calcite-tooltip/index.js","@esri/calcite-components/dist/components/calcite-tree":"node_modules/@esri/calcite-components/dist/components/calcite-tree/index.js","@esri/calcite-components/dist/components/calcite-tree-item":"node_modules/@esri/calcite-components/dist/components/calcite-tree-item/index.js","@esri/calcite-design-tokens/dist/es6/core.js":"node_modules/@esri/calcite-design-tokens/dist/es6/core.js","@esri/calcite-design-tokens/dist/es6/global.js":"node_modules/@esri/calcite-design-tokens/dist/es6/global.js","@floating-ui/core":"node_modules/@floating-ui/core/dist/floating-ui.core.mjs","@floating-ui/dom":"node_modules/@floating-ui/dom/dist/floating-ui.dom.mjs","@floating-ui/utils":"node_modules/@floating-ui/utils/dist/floating-ui.utils.mjs","@floating-ui/utils/dom":"node_modules/@floating-ui/utils/dist/floating-ui.utils.dom.mjs","@lit/reactive-element":"node_modules/@lit/reactive-element/reactive-element.js","@lit/reactive-element/decorators/property.js":"node_modules/@lit/reactive-element/decorators/property.js","@lit/reactive-element/decorators/state.js":"node_modules/@lit/reactive-element/decorators/state.js","color":"node_modules/color/index.js","color-convert":"node_modules/color-convert/index.js","color-name":"node_modules/color-name/index.js","color-string":"node_modules/color-string/index.js","composed-offset-position":"node_modules/composed-offset-position/dist/composed-offset-position.browser.min.mjs","countries-and-timezones":"node_modules/countries-and-timezones/esm/index.js","es-toolkit":"node_modules/es-toolkit/dist/index.mjs","es-toolkit/compat":"node_modules/es-toolkit/dist/compat/index.mjs","es-toolkit/predicate":"node_modules/es-toolkit/dist/predicate/index.mjs","es-toolkit/string":"node_modules/es-toolkit/dist/string/index.mjs","focus-trap":"node_modules/focus-trap/dist/focus-trap.esm.js","lit":"node_modules/lit/index.js","lit-element/lit-element.js":"node_modules/lit-element/lit-element.js","lit-html":"node_modules/lit-html/lit-html.js","lit-html/directive.js":"node_modules/lit-html/directive.js","lit-html/directives/class-map.js":"node_modules/lit-html/directives/class-map.js","lit-html/directives/keyed.js":"node_modules/lit-html/directives/keyed.js","lit-html/directives/live.js":"node_modules/lit-html/directives/live.js","lit-html/directives/ref.js":"node_modules/lit-html/directives/ref.js","lit-html/directives/repeat.js":"node_modules/lit-html/directives/repeat.js","lit-html/directives/style-map.js":"node_modules/lit-html/directives/style-map.js","lit-html/is-server.js":"node_modules/lit-html/is-server.js","lit-html/static.js":"node_modules/lit-html/static.js","lit/decorators/property.js":"node_modules/lit/decorators/property.js","lit/decorators/state.js":"node_modules/lit/decorators/state.js","lit/directive.js":"node_modules/lit/directive.js","lit/directives/class-map.js":"node_modules/lit/directives/class-map.js","lit/directives/keyed.js":"node_modules/lit/directives/keyed.js","lit/directives/live.js":"node_modules/lit/directives/live.js","lit/directives/ref.js":"node_modules/lit/directives/ref.js","lit/directives/repeat.js":"node_modules/lit/directives/repeat.js","lit/directives/style-map.js":"node_modules/lit/directives/style-map.js","lit/static-html.js":"node_modules/lit/static-html.js","luxon":"node_modules/luxon/build/es6/luxon.mjs","sortablejs":"node_modules/sortablejs/modular/sortable.esm.js","tabbable":"node_modules/tabbable/dist/index.esm.js","timezone-groups/groupByName":"node_modules/timezone-groups/dist/groupByName/index.mjs","timezone-groups/groupByOffset":"node_modules/timezone-groups/dist/groupByOffset/index.mjs","timezone-groups/groupByOffset/strategy/native":"node_modules/timezone-groups/dist/groupByOffset/strategy/native/index.mjs","timezone-groups/groupByRegion":"node_modules/timezone-groups/dist/groupByRegion/index.mjs","timezone-groups/utils/region":"node_modules/timezone-groups/dist/utils/region.mjs","timezone-groups/utils/time-zones":"node_modules/timezone-groups/dist/utils/time-zones.mjs","tslib":"node_modules/tslib/tslib.es6.mjs"};

  const injectedBases = new Set();
  function ensureImportMap(base) {
    if (injectedBases.has(base)) return;
    const imports = {};
    for (const sp of Object.keys(IMPORT_MAP)) imports[sp] = new URL(IMPORT_MAP[sp], base).href;
    // calcite runtime 以副作用方式 import main.css（无 type 属性），浏览器不能直接当模块加载；
    // 把解析后的 CSS 绝对 URL 重映射到包内 ESM shim（fetch 真 CSS 并注入 style 元素）。
    imports[new URL('node_modules/@esri/calcite-components/dist/cdn/main.css', base).href] =
      new URL('node_modules/@esri/calcite-components/dist/cdn/main.css.mjs', base).href;
    const el = document.createElement('script');
    el.type = 'importmap';
    el.textContent = JSON.stringify({ scopes: { [base]: imports } });
    document.head.appendChild(el);
    // 5.x 不再自动注入主题 CSS，托管侧需显式加载（字体走相对路径，包内 assets 已含）
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = base + 'assets/esri/themes/light/main.css';
    document.head.appendChild(link);
    injectedBases.add(base);
  }

  function create(container, opts, util, conv) {
    if (!container) throw Error('请传入地图容器');
    if (location.protocol === 'file:') {
      throw Error('@arcgis/core 托管引擎需要 http(s) 托管加载（ESM 模块与 assets 不支持 file:// 双击打开）。' +
        '请用静态服务器托管本目录后经 http 访问，或改用 maplibre / leaflet / esri 引擎。');
    }
    if (!opts.url && !opts.tileUrl) throw Error('需要 ArcGIS 服务地址 url 或瓦片模板 tileUrl');

    const base = (() => {
      let b = new URL(opts.arcgisBase || DEFAULT_BASE, document.baseURI).href;
      return b.endsWith('/') ? b : b + '/';
    })();

    container.style.position = container.style.position || 'relative';
    container.style.background = opts.background || '#0a1628';
    const root = document.createElement('div');
    root.style.cssText = 'position:absolute;inset:0';
    container.appendChild(root);
    const status = document.createElement('div');
    status.style.cssText = 'position:absolute;left:12px;bottom:12px;z-index:1000;padding:6px 12px;border-radius:8px;font:12px/1.5 system-ui,"Microsoft YaHei",sans-serif;color:#cfe3ff;background:rgba(8,16,32,.82);border:1px solid rgba(120,170,255,.3);max-width:80%;pointer-events:none';
    status.textContent = '正在加载 ArcGIS 引擎…';
    container.appendChild(status);
    const tooltip = document.createElement('div');
    tooltip.style.cssText = 'position:absolute;z-index:1001;display:none;padding:3px 8px;border-radius:6px;font:12px/1.4 system-ui,"Microsoft YaHei",sans-serif;color:#eaf6ff;background:rgba(8,16,32,.9);border:1px solid rgba(120,170,255,.35);pointer-events:none;white-space:nowrap';
    container.appendChild(tooltip);

    let view = null, map = null, poiLayer = null, M = null, ro = null;
    let destroyed = false, pendingSelect = null, searchBox = null;
    const pois = [];
    let readyResolve, readyReject;
    const ready = new Promise((res, rej) => { readyResolve = res; readyReject = rej; });
    ready.catch(() => {}); // 防止未消费 ready 时的 unhandled rejection

    function setStatus(text, isError) {
      status.textContent = text;
      status.style.color = isError ? '#ffd7d7' : '#cfe3ff';
      status.style.borderColor = isError ? 'rgba(255,120,120,.5)' : 'rgba(120,170,255,.3)';
      status.style.display = text ? '' : 'none';
    }

    function markerSymbol(selected) {
      return new M.SimpleMarkerSymbol({
        style: 'circle',
        color: selected ? [253, 224, 71, .95] : [56, 189, 248, .9],
        size: selected ? 9 : 7,
        outline: { color: [234, 246, 255, 1], width: 1.5 }
      });
    }

    function makeGraphic(p, i) {
      const g = new M.Graphic({
        geometry: new M.Point({ longitude: p.lon, latitude: p.lat }),
        symbol: markerSymbol(false),
        attributes: { _i: i, name: p.name }
      });
      p._graphic = g;
      return g;
    }

    // 3D 相机高度与 2D zoom 的近似换算（按容器高度估算视野跨度）
    function altForZoom(zoom) {
      const h = container.clientHeight || 800;
      const alt = h * 40075016.686 / (256 * Math.pow(2, zoom)) / 2;
      return Math.max(200, Math.min(2e7, alt));
    }
    function zoomFromAlt(alt) {
      const h = container.clientHeight || 800;
      return Math.log2(h * 40075016.686 / (256 * 2 * Math.max(1, alt)));
    }

    function select(p, fireCallback = true) {
      if (!p) return;
      pois.forEach(q => { if (q._graphic) q._graphic.symbol = markerSymbol(q === p); });
      if (view) {
        const zoom = view.type === '2d' ? view.zoom : zoomFromAlt(view.camera.position.z);
        const target = view.type === '2d'
          ? { center: [p.lon, p.lat], zoom }
          : { position: { longitude: p.lon, latitude: p.lat, z: altForZoom(zoom) } };
        view.goTo(target).catch(() => {});
      } else pendingSelect = p;
      if (fireCallback) opts.onSelect && opts.onSelect(p);
    }

    function addPoi(input) {
      const arr = Array.isArray(input) ? input : [input];
      arr.forEach(raw => {
        const p = util.normalizePoi(raw, conv);
        if (!p) return;
        const i = pois.length;
        pois.push(p);
        if (poiLayer) poiLayer.add(makeGraphic(p, i));
      });
      return pois.length;
    }

    function buildSearch() {
      if (!opts.search) return;
      searchBox = document.createElement('div');
      searchBox.style.cssText = 'position:absolute;top:12px;right:12px;z-index:1000;display:flex;gap:6px;align-items:center;background:rgba(8,16,32,.9);border:1px solid rgba(120,170,255,.35);border-radius:8px;padding:5px 8px';
      const input = document.createElement('input');
      input.type = 'search'; input.placeholder = '搜索 POI…';
      input.style.cssText = 'width:160px;background:transparent;border:0;outline:0;color:#eaf2ff;font:13px system-ui,"Microsoft YaHei",sans-serif';
      const btn = document.createElement('button');
      btn.textContent = '定位'; btn.type = 'button';
      btn.style.cssText = 'background:#1d4ed8;color:#fff;border:0;border-radius:6px;padding:3px 10px;cursor:pointer;font:12px system-ui,"Microsoft YaHei",sans-serif';
      function go() {
        const kw = input.value.trim().toLowerCase();
        if (!kw) return;
        const hit = pois.find(p => p.name.toLowerCase().includes(kw));
        if (hit) { select(hit); setStatus('已定位：' + hit.name); }
        else setStatus('未找到匹配 POI：' + input.value.trim(), true);
      }
      btn.addEventListener('click', go);
      input.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
      searchBox.appendChild(input); searchBox.appendChild(btn);
      container.appendChild(searchBox);
    }

    function wireInteraction() {
      view.on('click', ev => {
        view.hitTest(ev).then(res => {
          const hit = res.results.find(r => r.graphic && r.graphic.layer === poiLayer);
          if (hit) select(pois[hit.graphic.attributes._i]);
        }).catch(() => {});
      });
      let lastHover = 0;
      view.on('pointer-move', ev => {
        const now = Date.now();
        if (now - lastHover < 80 || !pois.length) return;
        lastHover = now;
        view.hitTest(ev).then(res => {
          const hit = res.results.find(r => r.graphic && r.graphic.layer === poiLayer);
          if (hit) {
            tooltip.textContent = hit.graphic.attributes.name;
            tooltip.style.left = (ev.x + 12) + 'px';
            tooltip.style.top = (ev.y + 12) + 'px';
            tooltip.style.display = '';
          } else tooltip.style.display = 'none';
        }).catch(() => {});
      });
    }

    async function init() {
      // lumina/calcite/toolkit 在模块求值期引用 process.env.NODE_ENV（出厂假定打包器做替换）；
      // 浏览器裸托管 ESM 需补最小 process shim。不覆盖宿主已有定义，只补缺省字段。
      if (!window.process) window.process = { env: {} };
      if (!window.process.env) window.process.env = {};
      if (window.process.env.NODE_ENV == null) window.process.env.NODE_ENV = 'production';
      ensureImportMap(base);
      const [mods, meta] = await Promise.all([
        Promise.all([
          import(base + 'Map.js'),
          import(base + 'views/MapView.js'),
          import(base + 'Basemap.js'),
          import(base + 'layers/TileLayer.js'),
          import(base + 'layers/WebTileLayer.js'),
          import(base + 'layers/GraphicsLayer.js'),
          import(base + 'Graphic.js'),
          import(base + 'geometry/Point.js'),
          import(base + 'geometry/SpatialReference.js'),
          import(base + 'symbols/SimpleMarkerSymbol.js'),
          import(base + 'config.js')
        ]).then(([Map, MapView, Basemap, TileLayer, WebTileLayer, GraphicsLayer, Graphic, Point, SpatialReference, SimpleMarkerSymbol, esriConfig]) =>
          ({ Map: Map.default, MapView: MapView.default, Basemap: Basemap.default, TileLayer: TileLayer.default,
             WebTileLayer: WebTileLayer.default,
             GraphicsLayer: GraphicsLayer.default, Graphic: Graphic.default, Point: Point.default,
             SpatialReference: SpatialReference.default, SimpleMarkerSymbol: SimpleMarkerSymbol.default,
             esriConfig: esriConfig.default })),
        opts.url ? util.arcgisJson(opts.url, opts.token).catch(err => ({ __error: err })) : Promise.resolve(null)
      ]);
      if (destroyed) return;
      if (meta && meta.error) throw Error(meta.error.message || '服务返回错误');
      M = mods;
      M.esriConfig.assetsPath = base + 'assets';

      const ti = meta && meta.tileInfo;
      const wkid = Number((ti && ti.spatialReference && (ti.spatialReference.latestWkid || ti.spatialReference.wkid))
        || (meta && meta.spatialReference && (meta.spatialReference.latestWkid || meta.spatialReference.wkid)) || 3857);
      const geographic = [4326, 4490, 4610, 4214].includes(wkid);
      const lods = ti && ti.lods ? ti.lods.map(l => l.level) : null;
      const minZoom = opts.minZoom != null ? opts.minZoom : (lods ? Math.min(...lods) : 0);
      const maxZoom = opts.maxZoom != null ? opts.maxZoom : (lods ? Math.max(...lods) : 18);

      // 5.x 分层：TileLayer = ArcGIS 缓存地图服务（接 url，自读 ?f=json 元数据与瓦片方案）；
      // WebTileLayer = 通用 XYZ urlTemplate。显式 tileUrl 优先（与 tile-map 语义一致）。
      if (opts.token && opts.url) {
        const esc = opts.url.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        M.esriConfig.request.interceptors.push({
          urls: new RegExp('^' + esc),
          before: p => { p.requestOptions.query = Object.assign({}, p.requestOptions.query, { token: opts.token }); }
        });
      }
      const attr = opts.attribution || (meta && meta.copyrightText) || 'ArcGIS Server';
      let tileLayer;
      if (opts.tileUrl) {
        let tpl = opts.tileUrl;
        if (opts.token && !tpl.includes('token=')) tpl += (tpl.includes('?') ? '&' : '?') + 'token=' + encodeURIComponent(opts.token);
        tileLayer = new M.WebTileLayer(Object.assign({ urlTemplate: tpl, copyright: attr }, geographic && ti ? { tileInfo: ti } : {}));
      } else {
        tileLayer = new M.TileLayer({ url: opts.url, copyright: attr });
      }

      map = new M.Map({ basemap: new M.Basemap({ baseLayers: [tileLayer] }) });
      poiLayer = new M.GraphicsLayer({ id: 'cockpit-poi' });
      map.add(poiLayer);
      pois.forEach((p, i) => poiLayer.add(makeGraphic(p, i)));

      // 初始视野：center > 元数据 extent 中心 > 默认
      let center = opts.center, zoom = opts.zoom != null ? opts.zoom : Math.min(12, maxZoom);
      if (!center && meta && (meta.initialExtent || meta.fullExtent)) {
        const e = meta.initialExtent || meta.fullExtent;
        center = geographic
          ? [(e.xmin + e.xmax) / 2, (e.ymin + e.ymax) / 2]
          : util.mercToLonLat((e.xmin + e.xmax) / 2, (e.ymin + e.ymax) / 2);
      }
      if (!center) center = [108.3, 22.8];

      const use3D = !!opts.basemap3D && util.hasWebGL2();
      if (opts.basemap3D && !use3D) setStatus('当前环境无 WebGL2，3D 底图回退为 2D MapView', true);
      const ViewCtor = use3D ? (await import(base + 'views/SceneView.js')).default : M.MapView;
      if (destroyed) return;
      const viewProps = {
        container: root, map,
        // 5.x DefaultUI 仅支持 compass/navigation-toggle/zoom；attribution 已内置于视图（copyright 自动展示）
        ui: { components: ['zoom'] },
        constraints: { minZoom, maxZoom }
      };
      if (geographic) viewProps.spatialReference = new M.SpatialReference({ wkid: 4326 });
      if (use3D) viewProps.camera = { position: { longitude: center[0], latitude: center[1], z: altForZoom(zoom) }, heading: 0, tilt: 0.5 };
      else { viewProps.center = center; viewProps.zoom = zoom; }
      view = new ViewCtor(viewProps);
      await view.when();
      if (destroyed) { view.destroy(); view = null; return; }
      wireInteraction();
      if (pendingSelect) { const p = pendingSelect; pendingSelect = null; select(p, false); }
      if (!(opts.basemap3D && !use3D)) setStatus(''); // 无 WebGL2 的 3D 回退提示保留
      if (ro) ro.disconnect();
      ro = new ResizeObserver(() => { if (view && view.resize) view.resize(); });
      ro.observe(container);
      readyResolve(instance);
    }

    init().catch(err => {
      if (destroyed) return;
      setStatus('ArcGIS 引擎加载失败：' + (err && err.message || err) + '（需 http 托管与完整 vendor 目录）', true);
      readyReject(err);
    });

    buildSearch();
    addPoi(opts.poi);

    const instance = {
      engine: 'arcgis',
      ready,
      get native() { return view; },
      get map() { return map; },
      get pois() { return pois.slice(); },
      setCenter(lon, lat, zoom) {
        if (!view) return;
        if (view.type === '2d') {
          view.goTo({ center: [lon, lat], zoom: zoom != null ? zoom : view.zoom }, { animate: false }).catch(() => {});
        } else {
          const z = zoom != null ? zoom : zoomFromAlt(view.camera.position.z);
          view.goTo({ position: { longitude: lon, latitude: lat, z: altForZoom(z) } }).catch(() => {});
        }
      },
      zoomIn() {
        if (!view) return;
        if (view.type === '2d') view.zoomIn();
        else view.goTo({ position: Object.assign({}, view.camera.position, { z: view.camera.position.z / 2 }) }).catch(() => {});
      },
      zoomOut() {
        if (!view) return;
        if (view.type === '2d') view.zoomOut();
        else view.goTo({ position: Object.assign({}, view.camera.position, { z: view.camera.position.z * 2 }) }).catch(() => {});
      },
      addPoi,
      select,
      selectByName(name) { const p = pois.find(q => q.name === name); if (p) select(p); return !!p; },
      resize() { if (view && view.resize) view.resize(); },
      destroy() {
        if (destroyed) return;
        destroyed = true;
        if (ro) ro.disconnect();
        if (view) { view.destroy(); view = null; }
        pois.forEach(p => { delete p._graphic; });
        root.remove(); status.remove(); tooltip.remove();
        if (searchBox) searchBox.remove();
        readyReject(Error('地图已销毁'));
      }
    };
    return instance;
  }

  UI._mapEngines = UI._mapEngines || {};
  UI._mapEngines.arcgis = { create };
})(window.CockpitUI = window.CockpitUI || {});

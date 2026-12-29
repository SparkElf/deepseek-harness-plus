# 南宁市局默认底图组件（map-nanning）

`components/map-nanning.js` 是驾驶舱在**行业场景为警务（police，默认）时的默认 2D 底图组件**（通用场景默认用 `CockpitUI.map2D` 或部署配置的通用瓦片地图；每张驾驶舱地图都必须同时保留 3D 地图与 2D 地图）；调用前先读 DataOps 公开设置 `platform/customer_scene`：注册 `CockpitUI.nanningMap(container, options)`，在 `components/tile-map.js`（`CockpitUI.tileMap`，Leaflet 引擎）之上封装南宁市局矢量瓦片地图服务。不传任何服务参数即可使用默认的南宁市局底图（EPSG:4490 经纬度、南宁中心、3–18 级），并自动完成**基址选择**（内网直连 / 边界代理）、令牌获取、缓存、过期前续期与失败重试。

**正常可用时只用南宁市局底图，绝不降级。** 只有南宁底图确实不可用（两个候选基址都不可达 / 令牌拉不到 / 瓦片连续失败 / 内网不可达）时才降级到默认瓦片图层：由 `tile-map` 的瓦片层换用 `fallbackTileUrl` / `fallbackUrl` 指定的默认瓦片；两者留空时用内置的离线网格瓦片（内联 SVG data URL，零外网请求，仍由同一张 Leaflet 地图渲染）。**POI 覆盖层（`circleMarker` + 搜索）独立于底图**：`tile-map.js` 把 POI 放在独立的 `poiLayer`（`L.layerGroup().addTo(map)`）里，降级只调用 `tileLayer.setUrl()` 替换底图瓦片，不重建地图、不销毁 `pois`；无论南宁底图还是降级默认瓦片，POI 都照常显示、悬停、点击与搜索定位。

需要**真实地理底图**时优先用它；如果驾驶舱只要 2D/3D 行政区划色块、不需要瓦片底图，用 `components/maps.md` 的 `CockpitUI.map2D` / `map3D`（离线 GeoJSON，无网络）。

## 内联步骤

1. 内联 `vendor/leaflet@1.9.4/leaflet.css`（`<style>`）和 `vendor/leaflet@1.9.4/leaflet.js`（`<script>`，提供 `window.L`）。
2. 内联 `components/tile-map.js`（提供 `CockpitUI.tileMap`）。
3. 内联 `components/map-nanning.js`（提供 `CockpitUI.nanningMap`）。
4. 给容器明确宽高后调用：

```js
const map = CockpitUI.nanningMap(document.getElementById('map'), {
  // 全部可选；不传 baseUrl 即自动在内置候选间选择（内网直连 / 边界代理）
  // baseUrl: 'http://71.30.82.91:8095',  // 显式固定基址，覆盖自动选择（不探测）
  // baseUrls: ['http://a:8095', 'http://b/maps'], // 显式候选列表，按顺序探测
  // probeTimeout: 1500,  // 单个候选探测超时（毫秒）
  // modeBadge: true,     // 左下角模式角标（底图：内网直连 / 边界代理）
  // tokenPath: '/getToken/apidemo/71.30.82.91?type=1&days=15',
  // tilePath: '/server/apim/getTile/arcgis/nnvector/tile/{z}/{y}/{x}',
  // crs: 'EPSG:4490',
  // center: [108.3664, 22.8177],   // [经度, 纬度]
  // zoom: 10, minZoom: 3, maxZoom: 18,
  poi: [{ name: '青秀区政府', lon: 108.348, lat: 22.817 }],
  search: true,
  onSelect(p) { console.log(p.name, p.lon, p.lat); }
});
// 与 tileMap 同名的方法：map.setCenter(lon, lat, zoom) / zoomIn() / zoomOut() /
// addPoi(p) / select(p) / selectByName(name) / resize() / destroy()
// 扩展属性：map.ready(Promise<tileMap 实例>) / map.token / map.expiresAt /
// map.tileMap（内部 tileMap 实例）/ map.map（底层 Leaflet 实例）/ map.tileLayer /
// map.pois / map.convert / map.tileUrl / map.refreshToken() / map.retryNanning() /
// map.mode（'nanning' | 'fallback'）/ map.degraded / map.fallbackReason /
// map.baseUrl / map.baseKey（'intranet' | 'boundary' | 'custom'）/ map.baseLabel
```

首次建图会先选基址：显式 `baseUrl` 时同步走既有流程；自动选择时先在容器左下角显示“正在探测南宁市局地图服务…”并探测候选，选定后再取令牌建图（容器先显示“正在获取南宁市局地图令牌…”）；建图完成前调用的 `setCenter`/`addPoi` 等方法会排进队列，完成后自动补执行。传了显式 `token` 或命中缓存时，基址已确定的情况下同步建图（自动选择仍会等待约 1.5 秒的探测）。令牌获取失败且无缓存令牌时，组件不抛错，直接用降级底图建图并照常挂载 POI/搜索。

## 基址自动选择（内网直连 / 边界代理）

移动警务网手机里访问不到公安网内网地址 `http://71.30.82.91:8095`；边界 nginx 会把地图服务反代到「中继同域」的 `/maps/`，手机页面（origin = 中继域）访问 `${location.origin}/maps/...` 是同源。组件在运行时自动选基址，不写死、不手工切：

内置候选表（`map-nanning.js` 的 `BASE_CANDIDATES` 常量，只改这一处）：

| 候选 | `key` | 基址 | 说明 |
|---|---|---|---|
| 内网直连 | `intranet` | `http://71.30.82.91:8095` | 公安网内网直连（PC 公安网优先） |
| 边界代理 | `boundary` | `${location.origin}/maps` | 页面同源 `/maps`，边界 nginx 反代（手机优先） |

边界 nginx 需要的地图反代（`proxy_pass` 末尾保留斜杠，去掉 `/maps/` 前缀后转发 `/getToken/...` 与 `/server/...`）：

```nginx
location /maps/ {
    proxy_pass http://71.30.82.91:8095/;
}
```

选择顺序：

1. **显式覆盖**：`options.baseUrl`（字符串）优先级最高，作为固定基址，不再探测；`options.baseUrls`（字符串数组，按顺序探测）次之。两者都未传时走自动选择。若同时显式给出 `tokenUrl` 与 `tileUrl`（两个完整地址），基址不参与拼接，也不探测。
2. **环境判定**：`window.dshNative !== undefined`（Android 万相 App 的 GeckoView 桥）或窄视口（`matchMedia('(max-width: 767px)')` 命中 / `window.innerWidth <= 767`）→ **先试边界代理**；否则（PC 公安网宽视口）→ **先试内网直连**。
3. **会话记忆**：选中的候选记到 `sessionStorage`，key 为 `dshmb-nanning-map-base`（值为 `intranet` 或 `boundary`）；同一会话后续地图直接沿用该候选，不再探测（该候选拿不到令牌时再探测另一个；运行期降级时清除记忆）。无 `sessionStorage` 权限（如不透明源 iframe）时忽略记忆，不影响使用。
4. **可达性探测**（约 1.5 秒超时，可用 `probeTimeout` 调整）：对每个候选先用令牌接口拿令牌（沿用令牌缓存；显式 `token` 时跳过），再用 `<img>` 加载一张探测瓦片（按当前中心/级别换算瓦片行列号；`<img>` 不受 CORS 限制，比令牌 `fetch` 更可靠）。两步都成功才算该候选可用；失败/超时（含非 2xx，如 429）→ 自动换下一个候选重试。
5. **两个候选都不通**：直接按既有降级流程建图（降级默认瓦片 + POI 保留，不重建地图），显示降级徽标并可调用 `map.retryNanning()` 重新探测恢复。

当前模式可在左下角角标查看：`底图：内网直连` / `底图：边界代理`（`modeBadge: false` 可关闭）；脚本也可读 `map.baseUrl` / `map.baseKey` / `map.baseLabel`。

## 默认服务参数

| 项 | 默认值 | 说明 |
|---|---|---|
| `baseUrl` | `''`（自动选择） | 显式固定基址（覆盖自动选择，不探测）；留空按内置候选自动选（内网直连 / 边界代理） |
| `baseUrls` | `[]` | 显式候选基址列表，按顺序探测；优先级低于 `baseUrl`、高于环境自动选择 |
| `probeTimeout` | `1500` | 单个候选可达性探测超时（毫秒） |
| `modeBadge` | `true` | 左下角当前底图模式角标（内网直连 / 边界代理） |
| `tokenPath` | `/getToken/apidemo/71.30.82.91?type=1&days=15` | 令牌接口路径（返回 JWT，约 15 天有效） |
| `tilePath` | `/server/apim/getTile/arcgis/nnvector/tile/{z}/{y}/{x}` | 南宁市局最新矢量瓦片模板 |
| `crs` | `EPSG:4490` | 交给 tileMap 的 `crs` 解析为 `L.CRS.EPSG4326`（CGCS2000 经纬度与 WGS84 经纬度同为 LonLat 投影、变换与比例尺一致） |
| `center` | `[108.3664, 22.8177]` | `[经度, 纬度]`（与 tileMap 约定一致；对应示例页 `[22.8177, 108.3664]` 的纬度/经度顺序） |
| `zoom` / `minZoom` / `maxZoom` | `10` / `3` / `18` | 初始级别与缩放范围 |
| `attribution` | `南宁市局` | 右下角来源标注 |
| `convert` | `wgs84` | POI 坐标来源：`gcj02` / `bd09` / `wgs84` |
| `poi` / `search` / `onSelect` / `background` | `[]` / `true` / `null` / `#0a1628` | 原样透传给 `CockpitUI.tileMap` |
| `refreshSkewMs` | `60000` | 过期前提前 60 秒续期 |
| `tokenTimeout` | `6000` | 令牌请求超时（毫秒），超时按获取失败处理；探测阶段的令牌请求用 `probeTimeout` |
| `refreshCooldownMs` | `30000` | 瓦片连续报错触发令牌刷新/降级判定的最小间隔 |
| `fallbackTileUrl` | `''` | 降级底图完整瓦片模板；留空用内置离线网格瓦片。可用 `{token}` 占位 |
| `fallbackUrl` | `''` | 降级用 ArcGIS MapServer 基址，自动拼 `/tile/{z}/{y}/{x}`（优先级低于 `fallbackTileUrl`） |
| `fallbackToken` | `''` | 降级底图令牌（附到 `fallbackTileUrl` / `fallbackUrl`） |
| `fallbackAttribution` | `默认底图` | 降级后替换底图署名 |
| `fallbackNotice` | `南宁市局底图不可用，已切换到默认瓦片底图` | 降级提示条与状态文案前缀 |
| `onFallback(info)` | `null` | 降级回调，`info = { reason, mode, tileUrl, token, baseUrl, baseKey, baseLabel }` |

覆盖地址的三种方式（优先级从高到低）：

- `tileUrl`：完整瓦片模板，覆盖 `baseUrl + tilePath`；模板内可用 `{token}` 占位（不占位时自动追加 `?token=` 或 `&token=`）。
- `tokenUrl`：完整令牌地址，覆盖 `baseUrl + tokenPath`。
- `baseUrl` / `baseUrls`：固定基址或候选列表；令牌与瓦片路径仍用默认的相对路径（或配合自定义的 `tokenPath` / `tilePath`）。两者都省略时自动在「内网直连 / 边界代理」间选择。

## 令牌生命周期

- **自动获取**：未传 `token` 时，首次建图前 `fetch(tokenUrl)`（`tokenUrl` 基于选中的基址），按以下响应格式容错解析：纯文本 JWT、`Bearer xxx`、JSON `{token}`、`{access_token}`、`{data: {token}}`、`{data: "..."}`、`{result: {...}}`；HTML 错误页和坏 JSON 拒收。非 2xx（含 429）按获取失败处理。
- **缓存与并发去重**：令牌与过期时间按 `tokenUrl` 缓存在内存（不写入 HTML / localStorage）。同一页面多个地图共用缓存；并发请求复用同一个 Promise，只发一次请求。不同基址（内网直连 / 边界代理）的 `tokenUrl` 不同，各用各的缓存项。
- **过期前续期**：用 `atob` 解码 JWT payload 的 `exp`（秒 → 毫秒）；在 `exp - refreshSkewMs` 定时请求新令牌，成功后用 `tileMap.setTileUrl()` 换上新地址并重绘瓦片。非 JWT 或解不出 `exp` 的令牌不排定时器，按“未知过期时间”处理，交给瓦片错误兜底。
- **瓦片错误 / 401 刷新**：监听 Leaflet `tileerror`（瓦片 `<img>` 的 401/403 在浏览器里就是加载失败事件），10 秒内累计 3 次即强制刷新令牌；受 `refreshCooldownMs` 节流。拿到**新令牌**就换上新地址继续用南宁底图（不降级）；若令牌未变化、令牌接口失败，或刚刷新过仍连续报错，才降级。
- **显式令牌**：传 `token: 'xxx'` 直接使用且**跳过自动获取与自动续期**（包括瓦片错误触发的刷新）；瓦片连续失败时直接降级，手动 `retryNanning()` 重新探测候选并切回南宁瓦片地址、不请求令牌接口。

## 降级与 POI（默认瓦片底图）

- **触发条件**（只有这些才降级）：
  - 自动选择的两个候选基址探测都失败 / 超时（或显式 `baseUrls` 全部探测失败）→ 直接用降级底图建图（POI、搜索照常挂载）。
  - 首次建图前令牌接口失败（网络错误、超时、非 2xx、响应不可解析）且没有缓存旧令牌；自动选择或记忆的候选拿不到令牌时先试其它候选，全部失败才降级。
  - 有缓存旧令牌时先用旧令牌建图并继续按瓦片结果判断；瓦片连续失败后才降级。
  - 运行中 10 秒内连续 3 次 `tileerror`，且强制刷新令牌失败 / 令牌未变化 / 刷新冷却期仍在报错 → 降级（自动模式下同时清除 `sessionStorage` 记忆）。
  - **正常拿到令牌且瓦片加载成功时绝不降级**，不触发 `onFallback`。
- **降级表现**：仅调用 `tileLayer.setUrl(fallback)` 切换底图瓦片（不重建 Leaflet 地图），更新底图署名，地图左下角显示「南宁市局底图不可用，已切换到默认瓦片底图（原因）」并保留常驻降级徽标（同时隐藏模式角标）；触发一次 `onFallback({reason, mode, tileUrl, token, baseUrl, baseKey, baseLabel})`；`map.mode === 'fallback'`、`map.degraded === true`、`map.fallbackReason` 给出原因（两个候选都失败时会列出各自失败原因）。
- **默认瓦片来源**：`fallbackTileUrl` → `fallbackUrl` → 内置离线网格瓦片（内联 SVG data URL，深色网格，与 `background` 同色系，零外网请求、不引入公网瓦片地址）。内网若有默认瓦片服务，传 `fallbackTileUrl`（XYZ 模板，可用 `{token}`）或 `fallbackUrl`（ArcGIS MapServer 基址）即可替换；降级底图需与地图同为 EPSG:4490/4326 瓦片方案，否则请自行保证投影一致。
- **POI 不丢**：`tile-map.js` 的 `poiLayer` 独立挂在同一张 Leaflet 地图上，`setTileUrl()` 只换 `tileLayer` 的 URL，不触碰 `poiLayer`、`pois` 和搜索控件。降级前已有点位、降级后 `addPoi()` 新增点位、`select`/`selectByName` 搜索定位都照常工作；`tile-map` 的 POI 逻辑未改动，只是增加 `tileLayer`/`setTileUrl`/`setAttribution`/`setStatus` 扩展点供本组件调用。
- **恢复**：降级后手动调用 `map.retryNanning()` 会重新探测候选基址（忽略会话记忆）、取令牌并切回南宁底图，成功才恢复并更新会话记忆、失败保持降级并刷新原因；显式 `baseUrl` 下等价于重新取令牌（显式令牌则只切回地址）。自动续期计时器在降级时停止。`onFallback` 只在进入降级时回调一次。

## 重要限制与排障

- **透明占位瓦片是防刷，不是图层故障**：在无正常会话的自动化环境（curl、默认无头浏览器等）直接请求 `nnvector` 瓦片，可能全程返回约 355 字节的纯透明 PNG，看起来像"瓦片透明/服务没数据"。这是服务端对无会话客户端的防刷占位，不代表服务不可用。`nanningMap` 的探测用 `<img>` 的 `onload` 判断可达性，不按像素透明度判定失败，因此不会因占位图触发降级；但无会话截图仍可能空白。确认真实出图必须在带正常会话 Cookie 的真实浏览器中渲染，并结合 `map.mode === 'nanning'`、无持续 `tileerror` 以及路网/区界/地标实际出现判断，不要用 curl 或透明像素截图下结论。
- **混合内容（HTTPS 页面 → HTTP 服务）**：浏览器会拦截 HTTPS 页面里的 `http://71.30.82.91:8095` 瓦片与令牌请求（Mixed Content），地图空白且控制台报 mixed content。此时边界代理 `${location.origin}/maps` 与页面同源（同为 HTTPS 也可用），组件在手机上会优先选它；PC 公安网页面建议经 **HTTP** 提供与展示，或用同源 `/maps/` 反代（边界 nginx 配置见上）。手工也可用 `baseUrl` / `tileUrl` / `tokenUrl` 指向其它同源/HTTPS 代理地址（代理需保留 `{z}/{y}/{x}` 路径与 `token` 查询参数）。
- **令牌接口 CORS**：瓦片以 `<img>` 加载不需要 CORS，探测瓦片也用 `<img>`；但 `fetch` 令牌接口跨源时需要服务端 `Access-Control-Allow-Origin`。手机经同源 `/maps/` 反代不存在 CORS 问题；若 PC 内网令牌接口未开 CORS，请用同源/反代转发令牌（把 `tokenUrl` 或 `baseUrl` 指到代理），或由宿主下发 `token` 选项。
- **仅内网可达**：`71.30.82.91:8095` 是公安网内网地址，公网/离线环境不可达；此时两个候选（内网直连、边界代理）探测都会失败，组件自动降级到默认瓦片底图（POI 照常显示）并给出降级提示，不抛错。`examples/nanning_default_map_preview.html` 可顶部改 `baseUrl`/`token` 在可访问环境验证；留空即自动选择。
- **边界 nginx 约定**：中继同域的 `/maps/` 必须 `proxy_pass http://71.30.82.91:8095/;`（末尾斜杠），使 `/maps/getToken/...` → `/getToken/...`、`/maps/server/apim/getTile/...` → `/server/apim/getTile/...`；否则探测会失败并回退内网直连或降级。
- **坐标系**：服务为 EPSG:4490（CGCS2000 经纬度），组件用 `L.CRS.EPSG4326` 相同的经纬度瓦片方案（与市局示例页 `L.CRS.EPSG4490` 定义等价）。叠加巡检/业务点位时按实际坐标来源设置 `convert`（`gcj02` / `bd09`）；`wgs84` 下不转换。
- **与四引擎门面的关系**：`map-nanning.js` 走的是 `tile-map.js`（Leaflet，`<img>` 瓦片，无需 WebGL/CORS），不依赖 `map-core.js`；需要 MapLibre/esri/@arcgis/core 多引擎时用 `components/map.md` 的 `CockpitUI.map`，但南宁市局默认可直接用本组件。
- **不要用公网瓦片**：降级底图默认离线；如内网有可用的默认瓦片服务用 `fallbackTileUrl`/`fallbackUrl` 覆盖。不要填 `tile.openstreetmap.org` 等公网瓦片（内网不可达，审计脚本 `scripts/audit_cockpit.py` 也会拦截）。

## 验收要点

- 内联 `leaflet.css` + `leaflet.js` + `tile-map.js` + `map-nanning.js` 后，不传参数即按环境自动探测候选并请求选中基址的令牌地址（PC 宽视口先内网直连，`window.dshNative` 或窄视口先边界代理），选中后写入 `sessionStorage` 的 `dshmb-nanning-map-base` 并在左下角显示模式角标；正常可用时不降级、不触发 `onFallback`。
- 首选候选探测失败（令牌接口失败、瓦片探测失败或超时约 1.5 秒）自动切到另一个候选并成功建图；两个候选都不通时组件不抛错，地图以默认瓦片底图创建并显示降级徽标，`onFallback` 触发一次，POI 仍可显示、点击、搜索，`retryNanning()` 可重新探测恢复。
- 显式 `baseUrl` 固定基址、不探测，优先级高于 `baseUrls` / 环境 / 会话记忆；显式 `baseUrls` 按顺序探测；显式 `token` 不发起令牌请求；`tokenUrl`/`tileUrl`/`center`/`zoom` 覆盖生效。
- 令牌接口返回纯文本 JWT、`{token}`、`{data:{token}}`、`{data:"..."}`、`{access_token}` 均可解析；同一页面多图并发只请求一次；过期前定时续期；瓦片连续报错先刷新令牌，新令牌继续南宁底图，失败/未变化/持续失败才降级且被节流。
- 降级只调用 `tileLayer.setUrl()`，不销毁地图、不丢 POI 图层（源仓库 `downstream/packages/plugins/cockpit-3d-generator/tests/nanning-map.spec.ts` 行为用例覆盖）。
- 自包含预览见 `examples/nanning_default_map_preview.html`（离线内联 Leaflet + 两个组件，顶部可改服务基址与令牌；留空自动选择并显示当前模式）；`examples/component_preview.html` 的 2D 视图使用本组件、3D 视图保留 `CockpitUI.map3D`；参考风格示例（`nanning_*` 等）右下角提供「2D 底图（南宁）」入口。

## 许可

Leaflet 1.9.4 © Vladimir Agafonkin 等，BSD-2-Clause。地图服务与瓦片数据归南宁市局所有，使用需遵守其接口约定与网络边界；组件包装代码随技能包发行。

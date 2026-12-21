# 南宁市局默认底图组件（map-nanning）

`components/map-nanning.js` 是驾驶舱的**默认底图组件**：注册 `CockpitUI.nanningMap(container, options)`，在 `components/tile-map.js`（`CockpitUI.tileMap`，Leaflet 引擎）之上封装南宁市局矢量瓦片地图服务。不传任何服务参数即可使用默认的南宁市局底图（EPSG:4490 经纬度、南宁中心、3–18 级），并自动完成令牌获取、缓存、过期前续期与失败重试。

**正常可用时只用南宁市局底图，绝不降级。** 只有南宁底图确实不可用（令牌拉不到 / 瓦片连续失败 / 内网不可达）时才降级到默认瓦片图层：由 `tile-map` 的瓦片层换用 `fallbackTileUrl` / `fallbackUrl` 指定的默认瓦片；两者留空时用内置的离线网格瓦片（内联 SVG data URL，零外网请求，仍由同一张 Leaflet 地图渲染）。**POI 覆盖层（`circleMarker` + 搜索）独立于底图**：`tile-map.js` 把 POI 放在独立的 `poiLayer`（`L.layerGroup().addTo(map)`）里，降级只调用 `tileLayer.setUrl()` 替换底图瓦片，不重建地图、不销毁 `pois`；无论南宁底图还是降级默认瓦片，POI 都照常显示、悬停、点击与搜索定位。

需要**真实地理底图**时优先用它；如果驾驶舱只要 2D/3D 行政区划色块、不需要瓦片底图，用 `components/maps.md` 的 `CockpitUI.map2D` / `map3D`（离线 GeoJSON，无网络）。

## 内联步骤

1. 内联 `vendor/leaflet@1.9.4/leaflet.css`（`<style>`）和 `vendor/leaflet@1.9.4/leaflet.js`（`<script>`，提供 `window.L`）。
2. 内联 `components/tile-map.js`（提供 `CockpitUI.tileMap`）。
3. 内联 `components/map-nanning.js`（提供 `CockpitUI.nanningMap`）。
4. 给容器明确宽高后调用：

```js
const map = CockpitUI.nanningMap(document.getElementById('map'), {
  // 全部可选；下面就是默认值，可按需覆盖
  // baseUrl: 'http://71.30.82.91:8095',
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
// map.mode（'nanning' | 'fallback'）/ map.degraded / map.fallbackReason
```

首次建图会先取令牌再创建地图（容器先显示“正在获取南宁市局地图令牌…”）；取到后再调用的 `setCenter`/`addPoi` 等方法会排进队列，建图完成后自动补执行。传了显式 `token` 或命中缓存时同步建图。令牌获取失败且无缓存令牌时，组件不抛错，直接用降级底图建图并照常挂载 POI/搜索。

## 默认服务参数

| 项 | 默认值 | 说明 |
|---|---|---|
| `baseUrl` | `http://71.30.82.91:8095` | 南宁市局地图服务基址（公安网内网，非内网不可达） |
| `tokenPath` | `/getToken/apidemo/71.30.82.91?type=1&days=15` | 令牌接口路径（返回 JWT，约 15 天有效） |
| `tilePath` | `/server/apim/getTile/arcgis/nnvector/tile/{z}/{y}/{x}` | 南宁市局最新矢量瓦片模板 |
| `crs` | `EPSG:4490` | 交给 tileMap 的 `crs` 解析为 `L.CRS.EPSG4326`（CGCS2000 经纬度与 WGS84 经纬度同为 LonLat 投影、变换与比例尺一致） |
| `center` | `[108.3664, 22.8177]` | `[经度, 纬度]`（与 tileMap 约定一致；对应示例页 `[22.8177, 108.3664]` 的纬度/经度顺序） |
| `zoom` / `minZoom` / `maxZoom` | `10` / `3` / `18` | 初始级别与缩放范围 |
| `attribution` | `南宁市局` | 右下角来源标注 |
| `convert` | `wgs84` | POI 坐标来源：`gcj02` / `bd09` / `wgs84` |
| `poi` / `search` / `onSelect` / `background` | `[]` / `true` / `null` / `#0a1628` | 原样透传给 `CockpitUI.tileMap` |
| `refreshSkewMs` | `60000` | 过期前提前 60 秒续期 |
| `tokenTimeout` | `6000` | 令牌请求超时（毫秒），超时按获取失败处理 |
| `refreshCooldownMs` | `30000` | 瓦片连续报错触发令牌刷新/降级判定的最小间隔 |
| `fallbackTileUrl` | `''` | 降级底图完整瓦片模板；留空用内置离线网格瓦片。可用 `{token}` 占位 |
| `fallbackUrl` | `''` | 降级用 ArcGIS MapServer 基址，自动拼 `/tile/{z}/{y}/{x}`（优先级低于 `fallbackTileUrl`） |
| `fallbackToken` | `''` | 降级底图令牌（附到 `fallbackTileUrl` / `fallbackUrl`） |
| `fallbackAttribution` | `默认底图` | 降级后替换底图署名 |
| `fallbackNotice` | `南宁市局底图不可用，已切换到默认瓦片底图` | 降级提示条与状态文案前缀 |
| `onFallback(info)` | `null` | 降级回调，`info = { reason, mode, tileUrl, token }` |

覆盖地址的三种方式（优先级从高到低）：

- `tileUrl`：完整瓦片模板，覆盖 `baseUrl + tilePath`；模板内可用 `{token}` 占位（不占位时自动追加 `?token=` 或 `&token=`）。
- `tokenUrl`：完整令牌地址，覆盖 `baseUrl + tokenPath`。
- `baseUrl`：只改基址，令牌与瓦片路径仍用默认的相对路径（或配合自定义的 `tokenPath` / `tilePath`）。

## 令牌生命周期

- **自动获取**：未传 `token` 时，首次建图前 `fetch(tokenUrl)`，按以下响应格式容错解析：纯文本 JWT、`Bearer xxx`、JSON `{token}`、`{access_token}`、`{data: {token}}`、`{data: "..."}`、`{result: {...}}`；HTML 错误页和坏 JSON 拒收。
- **缓存与并发去重**：令牌与过期时间按 `tokenUrl` 缓存在内存（不写入 HTML / localStorage）。同一页面多个地图共用缓存；并发请求复用同一个 Promise，只发一次请求。
- **过期前续期**：用 `atob` 解码 JWT payload 的 `exp`（秒 → 毫秒）；在 `exp - refreshSkewMs` 定时请求新令牌，成功后用 `tileMap.setTileUrl()` 换上新地址并重绘瓦片。非 JWT 或解不出 `exp` 的令牌不排定时器，按“未知过期时间”处理，交给瓦片错误兜底。
- **瓦片错误 / 401 刷新**：监听 Leaflet `tileerror`（瓦片 `<img>` 的 401/403 在浏览器里就是加载失败事件），10 秒内累计 3 次即强制刷新令牌；受 `refreshCooldownMs` 节流。拿到**新令牌**就换上新地址继续用南宁底图（不降级）；若令牌未变化、令牌接口失败，或刚刷新过仍连续报错，才降级。
- **显式令牌**：传 `token: 'xxx'` 直接使用且**跳过自动获取与自动续期**（包括瓦片错误触发的刷新）；瓦片连续失败时直接降级，手动 `retryNanning()` 只切回南宁瓦片地址、不请求令牌接口。

## 降级与 POI（默认瓦片底图）

- **触发条件**（只有这些才降级）：
  - 首次建图前令牌接口失败（网络错误、超时、非 2xx、响应不可解析）且没有缓存旧令牌 → 直接用降级底图建图（POI、搜索照常挂载）。
  - 有缓存旧令牌时先用旧令牌建图并继续按瓦片结果判断；瓦片连续失败后才降级。
  - 运行中 10 秒内连续 3 次 `tileerror`，且强制刷新令牌失败 / 令牌未变化 / 刷新冷却期仍在报错 → 降级。
  - **正常拿到令牌且瓦片加载成功时绝不降级**，不触发 `onFallback`。
- **降级表现**：仅调用 `tileLayer.setUrl(fallback)` 切换底图瓦片（不重建 Leaflet 地图），更新底图署名，地图左下角显示「南宁市局底图不可用，已切换到默认瓦片底图（原因）」并保留常驻降级徽标；触发一次 `onFallback({reason, mode, tileUrl, token})`；`map.mode === 'fallback'`、`map.degraded === true`、`map.fallbackReason` 给出原因。
- **默认瓦片来源**：`fallbackTileUrl` → `fallbackUrl` → 内置离线网格瓦片（内联 SVG data URL，深色网格，与 `background` 同色系，零外网请求、不引入公网瓦片地址）。内网若有默认瓦片服务，传 `fallbackTileUrl`（XYZ 模板，可用 `{token}`）或 `fallbackUrl`（ArcGIS MapServer 基址）即可替换；降级底图需与地图同为 EPSG:4490/4326 瓦片方案，否则请自行保证投影一致。
- **POI 不丢**：`tile-map.js` 的 `poiLayer` 独立挂在同一张 Leaflet 地图上，`setTileUrl()` 只换 `tileLayer` 的 URL，不触碰 `poiLayer`、`pois` 和搜索控件。降级前已有点位、降级后 `addPoi()` 新增点位、`select`/`selectByName` 搜索定位都照常工作；`tile-map` 的 POI 逻辑未改动，只是增加 `tileLayer`/`setTileUrl`/`setAttribution`/`setStatus` 扩展点供本组件调用。
- **恢复**：降级后手动调用 `map.retryNanning()`（或 `map.refreshToken()`）会重新取令牌并切回南宁底图，成功才恢复、失败保持降级；自动续期计时器在降级时停止。`onFallback` 只在进入降级时回调一次。
- **降级不抛错**：任何令牌/瓦片失败都收敛为状态提示与降级，不让整个驾驶舱组件抛异常。

## 重要限制与排障

- **混合内容（HTTPS 页面 → HTTP 服务）**：浏览器会拦截 HTTPS 页面里的 `http://71.30.82.91:8095` 瓦片与令牌请求（Mixed Content），地图空白且控制台报 mixed content。驾驶舱必须经 **HTTP** 提供与展示；或把地图服务（瓦片与令牌接口）用 HTTPS 反向代理到同源/HTTPS 域名，再用 `baseUrl` / `tileUrl` / `tokenUrl` 指向代理地址（代理需保留 `{z}/{y}/{x}` 路径与 `token` 查询参数）。
- **令牌接口需要 CORS**：瓦片以 `<img>` 加载不需要 CORS，但 `fetch` 令牌接口跨源时需要服务端 `Access-Control-Allow-Origin`。若内网令牌接口未开 CORS，请用同源/反代转发令牌（把 `tokenUrl` 指到代理），或由宿主下发 `token` 选项。瓦片本身仍走 `<img>`，不要求 CORS。
- **仅内网可达**：`71.30.82.91:8095` 是公安网内网地址，公网/离线环境不可达；此时组件会先尝试令牌，失败后自动降级到默认瓦片底图（POI 照常显示）并给出降级提示，不抛错。`examples/nanning_default_map_preview.html` 可顶部改 `baseUrl`/`token` 在可访问环境验证。
- **坐标系**：服务为 EPSG:4490（CGCS2000 经纬度），组件用 `L.CRS.EPSG4326` 相同的经纬度瓦片方案（与市局示例页 `L.CRS.EPSG4490` 定义等价）。叠加巡检/业务点位时按实际坐标来源设置 `convert`（`gcj02` / `bd09`）；`wgs84` 下不转换。
- **与四引擎门面的关系**：`map-nanning.js` 走的是 `tile-map.js`（Leaflet，`<img>` 瓦片，无需 WebGL/CORS），不依赖 `map-core.js`；需要 MapLibre/esri/@arcgis/core 多引擎时用 `components/map.md` 的 `CockpitUI.map`，但南宁市局默认可直接用本组件。
- **不要用公网瓦片**：降级底图默认离线；如内网有可用的默认瓦片服务用 `fallbackTileUrl`/`fallbackUrl` 覆盖。不要填 `tile.openstreetmap.org` 等公网瓦片（内网不可达，审计脚本 `scripts/audit_cockpit.py` 也会拦截）。

## 验收要点

- 内联 `leaflet.css` + `leaflet.js` + `tile-map.js` + `map-nanning.js` 后，不传参数即请求默认令牌地址并按 EPSG:4490 经纬度底图渲染（需内网可达）；正常可用时不降级、不触发 `onFallback`。
- 显式 `token` 不发起令牌请求；`baseUrl`/`tokenUrl`/`tileUrl`/`center`/`zoom` 覆盖生效。
- 令牌接口返回纯文本 JWT、`{token}`、`{data:{token}}`、`{data:"..."}`、`{access_token}` 均可解析；同一页面多图并发只请求一次；过期前定时续期；瓦片连续报错先刷新令牌，新令牌继续南宁底图，失败/未变化/持续失败才降级且被节流。
- 令牌接口不可达时组件不抛错，地图以默认瓦片底图创建并显示降级徽标；`onFallback` 触发一次；POI 仍可显示、点击、搜索。
- 降级只调用 `tileLayer.setUrl()`，不销毁地图、不丢 POI 图层（`tests/nanning-map.spec.ts` 行为用例覆盖）。
- 自包含预览见 `examples/nanning_default_map_preview.html`（离线内联 Leaflet + 两个组件，顶部可改服务地址与令牌）；`examples/component_preview.html` 的 2D 视图使用本组件、3D 视图保留 `CockpitUI.map3D`；参考风格示例（`nanning_*` 等）右下角提供「2D 底图（南宁）」入口。

## 许可

Leaflet 1.9.4 © Vladimir Agafonkin 等，BSD-2-Clause。地图服务与瓦片数据归南宁市局所有，使用需遵守其接口约定与网络边界；组件包装代码随技能包发行。
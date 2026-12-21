# 驾驶舱地图统一组件（四引擎）

**默认底图优先用 `components/map-nanning.md`**：`CockpitUI.nanningMap` 封装了南宁市局矢量瓦片地图的默认地址、EPSG:4490 与令牌自动续期（基于 `tile-map.js` 的 Leaflet 引擎），南宁服务不可用时才降级到默认瓦片底图且 POI 图层照常显示/搜索。需要任意 ArcGIS 服务地址或 MapLibre/esri/@arcgis/core 多引擎切换时再用本文件的门面。

`components/map-core.js` 提供统一门面 `CockpitUI.map(container, opts)`，按 `opts.engine` 选择渲染引擎，自动降级 + 手动切换。四个引擎适配器各自注册到 `CockpitUI._mapEngines`：

| 引擎 | 脚本 | 依赖（vendor） | 渲染 | 适用 |
|---|---|---|---|---|
| `maplibre` | `map-maplibre.js` | `maplibre-gl@5.24.1`（js+css） | GPU/WebGL2 | 主引擎：矢量/栅格、3D 倾斜、POI 自动标注避让 |
| `leaflet` | `map-leaflet.js` | `leaflet@1.9.4`（js+css） | CPU/DOM | 无 GPU 兜底，`<img>` 瓦片无需 CORS |
| `esri` | `map-esri.js` | `leaflet` + `esri-leaflet@3.0.19`（+`proj4`/`proj4leaflet` 地方坐标系） | CPU | 原生接 ArcGIS 瓦片/要素/动态/影像服务 |
| `arcgis` | `map-arcgis.js` | `@arcgis/core@5.2.13`（ESM+assets，**托管**） | GPU | 完整 ArcGIS Maps SDK，复杂交互/编辑/空间分析 |

`engine: 'auto'`（默认）= 有 WebGL2 且 maplibre 已注册 → `maplibre`，否则 `leaflet`。

## 内联顺序

```
leaflet.css + maplibre-gl.css            （<style>）
leaflet.js → proj4.js → proj4leaflet.js → esri-leaflet.js → maplibre-gl.js
map-core.js → map-maplibre.js → map-leaflet.js → map-esri.js [→ map-arcgis.js]
```

只用部分引擎时，内联对应依赖与适配器即可（`map-core.js` 必需）。`arcgis` 档需 http 托管（见下）。

## 调用

```js
const map = CockpitUI.map(document.getElementById('map'), {
  engine: 'auto',                 // auto | maplibre | leaflet | esri | arcgis
  url: 'http://内网/arcgis/rest/services/xxx/MapServer',
  token: '',                      // ArcGIS 令牌（secured 服务）
  center: [108.32, 22.82],        // [经度,纬度] WGS84
  zoom: 11,
  convert: 'gcj02',               // POI 坐标来源：gcj02(高德)/bd09(百度)/wgs84
  poi: [{ name: '长虹万科里', lon: 108.380861, lat: 22.840399 }],
  search: true,
  basemap3D: false,               // maplibre/arcgis 启用 3D 倾斜
  esriType: 'tile',               // esri 档：tile|feature|dynamic|image
  onSelect(p) { console.log(p.name, p.lon, p.lat); }
});
// map.engine / map.native(底层地图) / map.pois
// map.setCenter(lon,lat,zoom?) / zoomIn() / zoomOut()
// map.addPoi(p|array)->count / select(p) / selectByName(name)->bool
// map.resize() / map.destroy()
// CockpitUI.map.util.gcj02ToWgs84(lon,lat) / bd09ToWgs84(lon,lat) / hasWebGL2()
```

## 自动适配 ArcGIS

- 启动读 `{url}?f=json`（`fetch` 优先，跨域回退 **JSONP**，内网无需配 CORS 即可读元数据）。
- 按 `spatialReference.wkid` 选 CRS：102100/3857/900913 → Web Mercator；4326/4490 → 经纬度。地方独立坐标系经 `opts.crs`（proj4leaflet `L.Proj.CRS`）传入，该参数仅 `leaflet`/`esri` 档生效（`auto` 传了 `opts.crs` 会自动选 `leaflet`）。
- `engine: 'auto'` 时先按 WebGL2 选 MapLibre，若 MapLibre 初始化抛错（上下文创建失败等）自动回退 Leaflet，不黑屏。
- 瓦片地址默认 `{url}/tile/{z}/{y}/{x}`，`opts.tileUrl` 可覆盖；`token` 自动附加。

## 重要限制

- **MapLibre 栅格瓦片需服务端 CORS 或同源**（WebGL 纹理加载要求）。无 CORS 的内网 ArcGIS 请用 `leaflet`/`esri` 档（`<img>` 加载无需 CORS）。`auto` 在有 GPU 但服务无 CORS 时可能瓦片空白——此时手动切 `leaflet`。
- **@arcgis/core 必须 http 托管**：85MB+ ESM 模块 + assets，无法单文件双击离线。`map-arcgis.js` 检测 `file://` 会报错提示托管。万相托管/内网 nginx 满足。`opts.arcgisBase` 指向 vendored 包的可访问 URL。
- MapLibre 设 `preserveDrawingBuffer:true` 以支持快照导出。

## 验收

- 四档均经本地模拟 ArcGIS 服务 + 真实 ArcGIS 在线服务实测：瓦片加载、缩放、POI 搜索定位、GCJ-02→WGS84 转换。
- `auto` 在有 WebGL2 时正确选 maplibre。
- 自包含预览见 `examples/map_preview.html`（顶部填服务地址、选引擎）。

## 许可

MapLibre GL JS（BSD-3）、Leaflet（BSD-2）、esri-leaflet（Apache-2.0）、proj4/proj4leaflet（MIT）、@arcgis/core（Esri 许可，需遵守其条款）。组件包装代码随技能包发行。

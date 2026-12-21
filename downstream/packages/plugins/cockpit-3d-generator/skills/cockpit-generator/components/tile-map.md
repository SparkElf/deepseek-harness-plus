# ArcGIS 瓦片地图组件（tile-map）

需要南宁市局默认底图（固定服务地址、EPSG:4490、令牌自动获取/续期）时直接用上层封装 `components/map-nanning.md`（`CockpitUI.nanningMap`），它会调用本组件并提供 `tileLayer` / `setTileUrl` / `setAttribution` / `setStatus` 扩展点；降级只换底图瓦片 URL，独立挂在同一张地图上的 `poiLayer`（POI 标记与搜索）不受影响，南宁底图与降级默认瓦片下 POI 都照常显示/点击/搜索。

`components/tile-map.js` 接内网 **ArcGIS Server 的 MapServer 瓦片服务**（普通缓存瓦片），自动读取服务元数据、渲染可缩放底图，并叠加 POI、支持搜索/拾取/导出。底图引擎用 **Leaflet 1.9.4**（BSD-2，内联离线，见 `vendor/leaflet@1.9.4/`）。服务地址是参数，组件不硬编码任何在线地址。

## 接入步骤

1. 内联 `vendor/leaflet@1.9.4/leaflet.css`（`<style>`）和 `vendor/leaflet@1.9.4/leaflet.js`（`<script>`，提供 `window.L`）。
2. 内联 `components/tile-map.js`（注册 `window.CockpitUI.tileMap`）。
3. 给一个有明确宽高的容器，调用：

```js
const map = CockpitUI.tileMap(document.getElementById('map'), {
  url: 'http://内网IP/arcgis/rest/services/xxx/MapServer', // ArcGIS MapServer 基址
  token: '',                 // 可选：ArcGIS 令牌（ secured 服务）
  convert: 'gcj02',          // POI 坐标来源：gcj02(高德) / bd09(百度) / wgs84
  center: [108.32, 22.82],   // 可选：初始中心 [经度,纬度]（WGS84）
  zoom: 11,                  // 可选：初始级别
  poi: [                     // 可选：POI 数组或 GeoJSON Point FeatureCollection
    { name: '长虹万科里', lon: 108.380861, lat: 22.840399, cat: '商业' }
  ],
  search: true,              // 显示搜索框
  onSelect(p) { console.log(p.name, p.lon, p.lat); }
});
// map.setCenter(lon,lat,zoom) / zoomIn() / zoomOut() / addPoi({...}) /
// selectByName(name) / resize() / destroy() / map.map(Leaflet 实例) / map.pois
// map.convert.gcj02ToWgs84(lon,lat) / bd09ToWgs84(lon,lat)
```

## 自动适配 ArcGIS

- 启动时请求 `{url}?f=json` 读 `tileInfo`（LOD 级别、原点、256 瓦片）、`spatialReference`、`fullExtent`。
- **跨域回退**：`fetch` 失败（内网 ArcGIS 未开 CORS）时自动改用 **JSONP**（ArcGIS 支持 `callback`），无需服务端配 CORS。
- **坐标系**：wkid 102100/3857/900913 → Web Mercator（`L.CRS.EPSG3857`）；4326/4490 → 经纬度（`L.CRS.EPSG4326`）。ArcGIS 瓦片路径 `/tile/{z}/{y}/{x}` 与 Leaflet XYZ 一致。其他投影坐标系需 `options.crs` 手动指定（可配 proj4leaflet）。
- 瓦片地址默认 `{url}/tile/{z}/{y}/{x}`，可用 `options.tileUrl` 覆盖（如 WMTS/XYZ 模板）；`token` 自动附加。
- 元数据读不到时按默认/手动参数建图并提示，不黑屏。

## POI 与坐标转换

- POI 支持 `{name,lon,lat,...}` 或 GeoJSON Point Feature。`convert` 指定来源坐标系，组件自动转 WGS84 再落点（高德 GCJ-02、百度 BD-09 → WGS84）。
- 点击标记/列表选中并平移；搜索框按名称模糊匹配定位；`addPoi` 动态加点。
- 预览页含「拾取新增」（点地图加点，WGS84）和「导出 GeoJSON」。

## 验收要点

- 真实 ArcGIS MapServer 瓦片正常加载、可缩放平移（已用 Esri 在线样例服务实测）。
- 离线/内网：本地模拟 ArcGIS 瓦片服务实测通过，零 CDN 请求。
- POI 搜索/选中/新增、GCJ-02→WGS84 转换正确。
- 状态提示不遮挡缩放控件（`pointer-events:none`，置于左下）。
- 自包含预览见 `examples/tile_map_preview.html`（顶部填服务地址即可连接）。

## 许可

Leaflet 1.9.4 © Vladimir Agafonkin 等，BSD-2-Clause。组件包装代码随技能包发行。

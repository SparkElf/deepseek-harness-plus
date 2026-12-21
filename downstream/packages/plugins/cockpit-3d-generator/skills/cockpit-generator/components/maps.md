# 2D / 3D 行政区地图

本组件用于**不需要真实地理底图**的行政区划专题图（离线 GeoJSON、无网络请求）；3D 地图可保留 `CockpitUI.map3D`，2D 地图用默认南宁底图组件。需要真实地理底图时，默认用 `components/map-nanning.md` 的 `CockpitUI.nanningMap`（南宁市局矢量瓦片服务，依赖 Leaflet + `tile-map.js`；运行时自动在「内网直连」与页面同源 `/maps`「边界代理」间探测选择——手机/`dshNative` 或窄视口优先边界代理、PC 优先内网直连，选中结果记到 `sessionStorage`，两个候选都不通才降级到默认瓦片底图，降级时保留 POI 图层）。

两个组件使用相同的区划、数值和选区。`CockpitUI.map2D` 通过 SVG 绘制平面分区。`CockpitUI.map3D` 通过 Three.js r128 挤出地块，亮蓝色轮廓贴合各区顶面，选中区抬升并显示浅色标签。缺少 Three.js、浏览器不支持 WebGL 或绘图上下文丢失时，3D 实例自动改用 2D，保留选区和回调。

## 内联到单文件驾驶舱

按 `map-common.js` → `map-2d.js` → `map-3d.js` 的顺序内联经典脚本。3D 需要上层在调用前提供 `window.THREE`，只用 2D 可省略 Three.js 和 `map-3d.js`。地图按容器宽高居中，背景透明。请给容器明确的高度，南宁 12 区县建议留出至少 500 × 340 CSS 像素。

下面是完整的调用片段。在技能根目录运行这段 Node.js 代码，可将脚本和南宁边界直接写入同一份 HTML，生成文件可离线打开。数值仅用于演示，实际接入时换成业务数据。边界来自随包的阿里云 DataV 南宁行政区划文件。

```js
const fs = require('node:fs');
const read = path => fs.readFileSync(path, 'utf8');
const scripts = ['vendor/three@0.128.0/three.min.js', 'components/map-common.js',
  'components/map-2d.js', 'components/map-3d.js'];
const libraries = scripts.map(path =>
  '<script>' + read(path).replace(/<\/script/gi, '<\\/script') + '\n</script>'
).join('\n');
const boundary = JSON.stringify(JSON.parse(read('assets/geojson/450100_nanning_full.geojson')))
  .replace(/</g, '\\u003c');
fs.writeFileSync('map.html', `<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><title>南宁市区划</title>
<style>body{margin:0;background:#06162d}#map{height:100vh}</style>
<div id="map"></div>${libraries}
<script>
  const host = document.getElementById('map');
  const geoJSON = ${boundary};
  const values = Object.fromEntries(geoJSON.features.map((f, i) =>
    [f.properties.adcode, 30 + (i * 23) % 65]));
  const options = {
    geoJSON, values, ariaLabel: '南宁市区县', selected: '450103',
    onSelect(id, feature, value) {
      console.log(id, feature.properties.name, value);
    }
  };
  let map;
  function showMap(mode) {
    const selected = map ? map.selected : options.selected;
    map?.destroy();
    const create = mode === '3d' ? CockpitUI.map3D : CockpitUI.map2D;
    map = create(host, { ...options, selected });
    return map.mode;
  }
  showMap('3d');
</script></html>`);
```

将驾驶舱已有的切换按钮绑定到 `showMap('2d')` 或 `showMap('3d')`，用返回值显示实际模式。组件自身不加载数据、不访问网络，也不接管页面的其他元素。

## 数据与交互

- `geoJSON` 必填，传已解析的 `FeatureCollection`。支持 `Polygon`、`MultiPolygon`、孔洞和分离地块。每个行政区使用一个 Feature。坐标顺序为经度、纬度，投影保留北上东右并按中心纬度校正东西比例。适合市、县、省域等局部范围，不处理跨日期变更线的全球投影。
- `values` 为可选的数值对象。键优先用 `properties.adcode`，缺少编码时可用 `feature.id` 或区名。数值越大颜色越亮，3D 地块也越高。缺值区用灰蓝色，`0` 是有效数值。
- `selected` 为起始区划编码或区名。`ariaLabel` 可指定地图的无障碍名称。点击地块、标签或用 Tab 聚焦标签后按回车或空格，触发 `onSelect(id, feature, value)`。`id` 是字符串，`feature` 是原始对象，缺失的 `value` 为 `null`。
- `map.selected` 返回当前编码或 `null`。用 `map.select('450110')` 同步外部排行选择，`map.select(null)` 清空选区。程序调用不触发回调，未知编码返回 `false` 并保留现有选区。
- `map.mode` 是当前的 `'2d'` 或 `'3d'`。`ResizeObserver` 自动响应容器变化，也可在显示隐藏面板后调用 `map.resize()`。替换数据、切换模式或卸载前调用 `map.destroy()`，释放监听器、动画及图形资源。

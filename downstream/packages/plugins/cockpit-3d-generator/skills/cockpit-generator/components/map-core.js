/* 驾驶舱地图统一门面 + 共享工具。注册 CockpitUI.map(container, opts)。
   引擎适配器往 CockpitUI._mapEngines 注册 { create(container, opts, util) -> instance }。
   引擎：maplibre(GPU主) / leaflet(CPU兜底) / esri(ArcGIS服务) / arcgis(@arcgis/core托管)。
   auto = 有 WebGL2 走 maplibre，否则 leaflet。服务地址为参数，不硬编码在线地址。 */
;(function (UI) {
  'use strict';

  // ---- 坐标转换 GCJ-02 / BD-09 -> WGS84 ----
  const A = 6378245.0, EE = 0.00669342162296594323, PI = Math.PI;
  const outOfChina = (lon, lat) => lon < 72.004 || lon > 137.8347 || lat < 0.8293 || lat > 55.8271;
  function tLat(x, y) { let r = -100 + 2 * x + 3 * y + .2 * y * y + .1 * x * y + .2 * Math.sqrt(Math.abs(x)); r += (20 * Math.sin(6 * x * PI) + 20 * Math.sin(2 * x * PI)) * 2 / 3; r += (20 * Math.sin(y * PI) + 40 * Math.sin(y / 3 * PI)) * 2 / 3; r += (160 * Math.sin(y / 12 * PI) + 320 * Math.sin(y * PI / 30)) * 2 / 3; return r; }
  function tLon(x, y) { let r = 300 + x + 2 * y + .1 * x * x + .1 * x * y + .1 * Math.sqrt(Math.abs(x)); r += (20 * Math.sin(6 * x * PI) + 20 * Math.sin(2 * x * PI)) * 2 / 3; r += (20 * Math.sin(x * PI) + 40 * Math.sin(x / 3 * PI)) * 2 / 3; r += (150 * Math.sin(x / 12 * PI) + 300 * Math.sin(x / 30 * PI)) * 2 / 3; return r; }
  function gcj02ToWgs84(lon, lat) {
    if (outOfChina(lon, lat)) return [lon, lat];
    let dLat = tLat(lon - 105, lat - 35), dLon = tLon(lon - 105, lat - 35);
    const rad = lat / 180 * PI; let magic = Math.sin(rad); magic = 1 - EE * magic * magic; const sq = Math.sqrt(magic);
    dLat = (dLat * 180) / ((A * (1 - EE)) / (magic * sq) * PI); dLon = (dLon * 180) / (A / sq * Math.cos(rad) * PI);
    return [lon * 2 - (lon + dLon), lat * 2 - (lat + dLat)];
  }
  function bd09ToWgs84(lon, lat) {
    const x = lon - .0065, y = lat - .006, z = Math.sqrt(x * x + y * y) - .00002 * Math.sin(y * PI * 3000 / 180), th = Math.atan2(y, x) - .000003 * Math.cos(x * PI * 3000 / 180);
    return gcj02ToWgs84(z * Math.cos(th), z * Math.sin(th));
  }
  const converters = { gcj02: gcj02ToWgs84, bd09: bd09ToWgs84, wgs84: (a, b) => [a, b], none: (a, b) => [a, b] };

  // ---- Web Mercator ----
  const R = 20037508.342789244;
  const lonLatToMerc = (lon, lat) => [lon * R / 180, Math.log(Math.tan((90 + lat) * PI / 360)) / PI * R];
  const mercToLonLat = (x, y) => [x * 180 / R, Math.atan(Math.sinh(y * PI / R)) * 180 / PI];

  // ---- ArcGIS 元数据：fetch 优先，跨域回退 JSONP ----
  function arcgisJson(base, token) {
    const q = (base.includes('?') ? '&' : '?') + 'f=json' + (token ? '&token=' + encodeURIComponent(token) : '');
    const url = base + q;
    return fetch(url, { mode: 'cors' }).then(r => { if (!r.ok) throw Error('HTTP ' + r.status); return r.json(); })
      .catch(() => new Promise((resolve, reject) => {
        const cb = '__arcgis_cb_' + Math.random().toString(36).slice(2);
        const s = document.createElement('script');
        const timer = setTimeout(() => { cleanup(); reject(Error('元数据请求超时')); }, 15000);
        function cleanup() { clearTimeout(timer); delete window[cb]; s.remove(); }
        window[cb] = d => { cleanup(); d && d.error ? reject(Error(d.error.message || '服务错误')) : resolve(d); };
        s.onerror = () => { cleanup(); reject(Error('无法加载服务元数据')); };
        s.src = url + '&callback=' + cb; document.head.appendChild(s);
      }));
  }

  // ---- POI 规范化 ----
  function normalizePoi(p, conv) {
    let lon, lat, props;
    if (p && p.type === 'Feature' && p.geometry && p.geometry.type === 'Point') { [lon, lat] = p.geometry.coordinates; props = p.properties || {}; }
    else { lon = p.lon ?? p.lng ?? p.x; lat = p.lat ?? p.y; props = p; }
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) return null;
    const [wlon, wlat] = conv(lon, lat);
    return { name: props.name || props.title || '未命名', lon: wlon, lat: wlat, raw: props, feature: p };
  }

  function hasWebGL2() {
    try { const c = document.createElement('canvas'); return !!(window.WebGL2RenderingContext && c.getContext('webgl2')); } catch (_) { return false; }
  }

  const util = { gcj02ToWgs84, bd09ToWgs84, converters, lonLatToMerc, mercToLonLat, arcgisJson, normalizePoi, hasWebGL2, R };
  UI._mapUtil = util;
  const engines = UI._mapEngines = {};

  // ---- 统一门面 ----
  UI.map = function (container, options = {}) {
    if (!container) throw Error('请传入地图容器');
    const opts = Object.assign({
      engine: 'auto', url: '', tileUrl: '', token: '', center: null, zoom: null,
      minZoom: null, maxZoom: null, poi: [], convert: 'wgs84', onSelect: null,
      search: true, attribution: '', crs: null, basemap3D: false, background: '#0a1628'
    }, options);
    const auto = opts.engine === 'auto';
    // auto: GPU 可用走 MapLibre；传入自定义 CRS（地方坐标系，proj4leaflet）时走 Leaflet。
    let name = auto ? (hasWebGL2() && engines.maplibre && !opts.crs ? 'maplibre' : 'leaflet') : opts.engine;
    const eng = engines[name];
    if (!eng) throw Error('地图引擎未注册：' + name + '（需先内联对应适配器脚本）');
    const conv = converters[opts.convert] || converters.wgs84;
    let inst;
    try {
      inst = eng.create(container, opts, util, conv);
    } catch (error) {
      // auto 模式下 MapLibre 初始化失败（WebGL 上下文创建失败、着色器/贴图异常等）回退 Leaflet，不黑屏。
      if (auto && name === 'maplibre' && engines.leaflet) {
        container.replaceChildren();
        inst = engines.leaflet.create(container, opts, util, conv);
        name = 'leaflet';
      } else throw error;
    }
    inst.engine = name;
    return inst;
  };
  UI.map.util = util;
  UI.map.hasWebGL2 = hasWebGL2;
})(window.CockpitUI = window.CockpitUI || {});

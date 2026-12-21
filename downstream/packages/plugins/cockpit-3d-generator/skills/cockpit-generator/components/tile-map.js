/* ArcGIS 瓦片地图组件。依赖 Leaflet（window.L，先内联 leaflet.js + leaflet.css）。
   接内网 ArcGIS Server 的 MapServer 瓦片服务，自动读 ?f=json 元数据，支持 POI 叠加/搜索/坐标转换。
   注册 CockpitUI.tileMap(container, options)。服务地址是参数，不硬编码任何在线地址。 */
;(function (UI) {
  'use strict';

  // ---- 坐标转换：GCJ-02（高德）/ BD-09（百度）→ WGS84（OSM/Leaflet）----
  const A = 6378245.0, EE = 0.00669342162296594323, PI = Math.PI;
  const outOfChina = (lon, lat) => lon < 72.004 || lon > 137.8347 || lat < 0.8293 || lat > 55.8271;
  function tLat(x, y) {
    let r = -100 + 2 * x + 3 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
    r += (20 * Math.sin(6 * x * PI) + 20 * Math.sin(2 * x * PI)) * 2 / 3;
    r += (20 * Math.sin(y * PI) + 40 * Math.sin(y / 3 * PI)) * 2 / 3;
    r += (160 * Math.sin(y / 12 * PI) + 320 * Math.sin(y * PI / 30)) * 2 / 3;
    return r;
  }
  function tLon(x, y) {
    let r = 300 + x + 2 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
    r += (20 * Math.sin(6 * x * PI) + 20 * Math.sin(2 * x * PI)) * 2 / 3;
    r += (20 * Math.sin(x * PI) + 40 * Math.sin(x / 3 * PI)) * 2 / 3;
    r += (150 * Math.sin(x / 12 * PI) + 300 * Math.sin(x / 30 * PI)) * 2 / 3;
    return r;
  }
  function gcj02ToWgs84(lon, lat) {
    if (outOfChina(lon, lat)) return [lon, lat];
    let dLat = tLat(lon - 105, lat - 35), dLon = tLon(lon - 105, lat - 35);
    const rad = lat / 180 * PI; let magic = Math.sin(rad); magic = 1 - EE * magic * magic;
    const sq = Math.sqrt(magic);
    dLat = (dLat * 180) / ((A * (1 - EE)) / (magic * sq) * PI);
    dLon = (dLon * 180) / (A / sq * Math.cos(rad) * PI);
    return [lon * 2 - (lon + dLon), lat * 2 - (lat + dLat)];
  }
  function bd09ToWgs84(lon, lat) {
    const x = lon - 0.0065, y = lat - 0.006;
    const z = Math.sqrt(x * x + y * y) - 0.00002 * Math.sin(y * PI * 3000 / 180);
    const th = Math.atan2(y, x) - 0.000003 * Math.cos(x * PI * 3000 / 180);
    return gcj02ToWgs84(z * Math.cos(th), z * Math.sin(th));
  }
  const convert = { gcj02: gcj02ToWgs84, bd09: bd09ToWgs84, wgs84: (lon, lat) => [lon, lat], none: (lon, lat) => [lon, lat] };

  // ---- Web Mercator 地图单位 ↔ 经纬度 ----
  const R = 20037508.342789244;
  const lonLatToMerc = (lon, lat) => [lon * R / 180, Math.log(Math.tan((90 + lat) * PI / 360)) / PI * R];
  const mercToLonLat = (x, y) => [x * 180 / R, Math.atan(Math.sinh(y * PI / R)) * 180 / PI];

  // ---- ArcGIS 元数据：先 fetch，跨域失败回退 JSONP（ArcGIS 支持 callback）----
  function arcgisJson(base, token) {
    const q = (base.includes('?') ? '&' : '?') + 'f=json' + (token ? '&token=' + encodeURIComponent(token) : '');
    const url = base + q;
    return fetch(url, { mode: 'cors' }).then(r => { if (!r.ok) throw Error('HTTP ' + r.status); return r.json(); })
      .catch(() => new Promise((resolve, reject) => {
        const cb = '__arcgis_cb_' + Math.random().toString(36).slice(2);
        const s = document.createElement('script');
        const timer = setTimeout(() => { cleanup(); reject(Error('元数据请求超时')); }, 15000);
        function cleanup() { clearTimeout(timer); delete window[cb]; s.remove(); }
        window[cb] = data => { cleanup(); data && data.error ? reject(Error(data.error.message || '服务错误')) : resolve(data); };
        s.onerror = () => { cleanup(); reject(Error('无法加载服务元数据')); };
        s.src = url + '&callback=' + cb;
        document.head.appendChild(s);
      }));
  }

  function pickCRS(wkid, L) {
    const w = Number(wkid);
    if ([102100, 3857, 900913, 102113, 3785].includes(w)) return L.CRS.EPSG3857;
    if ([4326, 4490, 4610, 4214].includes(w)) return L.CRS.EPSG4326;
    return null;
  }

  UI.tileMap = function (container, options = {}) {
    const L = window.L;
    if (!L) throw Error('请先内联 Leaflet（window.L）');
    if (!container) throw Error('请传入地图容器');
    const opts = Object.assign({
      url: '', tileUrl: '', token: '', center: null, zoom: null,
      minZoom: null, maxZoom: null, crs: null, poi: [], convert: 'wgs84',
      onSelect: null, search: true, attribution: '', fitExtent: true, background: '#0a1628'
    }, options);
    if (!opts.url && !opts.tileUrl) throw Error('需要 ArcGIS 服务地址 url 或瓦片模板 tileUrl');

    container.style.position = container.style.position || 'relative';
    container.style.background = opts.background;
    const root = document.createElement('div');
    root.style.cssText = 'position:absolute;inset:0';
    container.appendChild(root);
    const status = document.createElement('div');
    status.style.cssText = 'position:absolute;left:12px;bottom:12px;z-index:1000;padding:6px 12px;border-radius:8px;font:12px/1.5 system-ui,"Microsoft YaHei",sans-serif;color:#cfe3ff;background:rgba(8,16,32,.82);border:1px solid rgba(120,170,255,.3);max-width:80%;pointer-events:none';
    status.textContent = '正在连接服务…';
    container.appendChild(status);

    const events = new AbortController();
    let map = null, tileLayer = null, poiLayer = null, destroyed = false, ro = null, tileErr = 0;
    const pois = [];
    const conv = convert[opts.convert] || convert.wgs84;

    function buildTileUrl() {
      return opts.tileUrl || (opts.url.replace(/\/$/, '') + '/tile/{z}/{y}/{x}' + (opts.token ? '?token=' + encodeURIComponent(opts.token) : ''));
    }

    function setStatus(text, isError) {
      status.textContent = text;
      status.style.color = isError ? '#ffd7d7' : '#cfe3ff';
      status.style.borderColor = isError ? 'rgba(255,120,120,.5)' : 'rgba(120,170,255,.3)';
      status.style.display = text ? '' : 'none';
    }

    function normalizePoi(p) {
      // 支持 {name,lon,lat,...} 或 GeoJSON Point Feature
      let lon, lat, props;
      if (p && p.type === 'Feature' && p.geometry && p.geometry.type === 'Point') {
        [lon, lat] = p.geometry.coordinates; props = p.properties || {};
      } else { lon = p.lon ?? p.lng ?? p.x; lat = p.lat ?? p.y; props = p; }
      if (!Number.isFinite(lon) || !Number.isFinite(lat)) return null;
      const [wlon, wlat] = conv(lon, lat);
      return { name: props.name || props.title || '未命名', lon: wlon, lat: wlat, raw: props, feature: p };
    }

    function makeMarker(p) {
      const m = L.circleMarker([p.lat, p.lon], {
        radius: 7, color: '#eaf6ff', weight: 1.5, fillColor: '#38bdf8', fillOpacity: .9
      });
      m.bindTooltip(p.name, { direction: 'top', offset: [0, -6], className: 'cockpit-poi-tip' });
      m.on('click', () => select(p));
      p._marker = m;
      return m;
    }

    function select(p) {
      pois.forEach(q => q._marker && q._marker.setStyle({ fillColor: q === p ? '#fde047' : '#38bdf8', radius: q === p ? 9 : 7 }));
      if (p && map) map.panTo([p.lat, p.lon]);
      opts.onSelect && opts.onSelect(p);
    }

    function addPoi(input) {
      const arr = Array.isArray(input) ? input : [input];
      arr.forEach(raw => {
        const p = normalizePoi(raw);
        if (!p) return;
        pois.push(p);
        if (poiLayer) poiLayer.addLayer(makeMarker(p));
      });
      return pois.length;
    }

    function buildSearch() {
      if (!opts.search) return;
      const Search = L.Control.extend({
        onAdd() {
          const box = L.DomUtil.create('div', 'cockpit-search');
          box.style.cssText = 'display:flex;gap:6px;align-items:center;background:rgba(8,16,32,.9);border:1px solid rgba(120,170,255,.35);border-radius:8px;padding:5px 8px';
          const input = L.DomUtil.create('input', '', box);
          input.type = 'search'; input.placeholder = '搜索 POI…';
          input.style.cssText = 'width:160px;background:transparent;border:0;outline:0;color:#eaf2ff;font:13px system-ui,"Microsoft YaHei",sans-serif';
          const btn = L.DomUtil.create('button', '', box);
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
          L.DomEvent.disableClickPropagation(box);
          L.DomEvent.disableScrollPropagation(box);
          return box;
        }
      });
      map.addControl(new Search({ position: 'topright' }));
    }

    function initMap(meta) {
      const ti = meta && meta.tileInfo;
      const wkid = (ti && ti.spatialReference && (ti.spatialReference.latestWkid || ti.spatialReference.wkid))
        || (meta && meta.spatialReference && (meta.spatialReference.latestWkid || meta.spatialReference.wkid));
      const crs = opts.crs || pickCRS(wkid, L) || L.CRS.EPSG3857;
      const lods = ti && ti.lods ? ti.lods.map(l => l.level) : null;
      const minZoom = opts.minZoom != null ? opts.minZoom : (lods ? Math.min(...lods) : 0);
      const maxZoom = opts.maxZoom != null ? opts.maxZoom : (lods ? Math.max(...lods) : 18);

      map = L.map(root, { crs, zoomControl: true, attributionControl: true, minZoom, maxZoom, zoomSnap: 0.5, background: opts.background });
      map.attributionControl.setPrefix('');
      const attr = opts.attribution || (meta && meta.copyrightText) || 'ArcGIS Server';
      const tileUrl = buildTileUrl();
      tileLayer = L.tileLayer(tileUrl, { minZoom, maxZoom, maxNativeZoom: maxZoom, attribution: attr, crossOrigin: false, errorTileUrl: '' });
      tileLayer.on('tileerror', () => { if (++tileErr === 3) setStatus('部分瓦片加载失败，请检查服务地址/权限/坐标系', true); });
      tileLayer.on('load', () => { if (tileErr === 0) setStatus(''); });
      tileLayer.addTo(map);

      poiLayer = L.layerGroup().addTo(map);
      addPoi(opts.poi);
      buildSearch();

      // 初始视野
      if (opts.center) map.setView([opts.center[1], opts.center[0]], opts.zoom != null ? opts.zoom : Math.min(12, maxZoom));
      else if (opts.zoom != null && meta && meta.initialExtent) {
        const e = meta.initialExtent; const c = mercToLonLat((e.xmin + e.xmax) / 2, (e.ymin + e.ymax) / 2);
        map.setView([c[1], c[0]], opts.zoom);
      } else if (opts.fitExtent && meta && meta.fullExtent) {
        const e = meta.fullExtent;
        const sw = crs === L.CRS.EPSG4326 ? [e.ymin, e.xmin] : mercToLonLat(e.xmin, e.ymin).reverse();
        const ne = crs === L.CRS.EPSG4326 ? [e.ymax, e.xmax] : mercToLonLat(e.xmax, e.ymax).reverse();
        try { map.fitBounds([sw, ne], { padding: [20, 20] }); } catch (_) { map.setView([22.8, 108.3], 10); }
      } else map.setView([22.8, 108.3], 10);

      setStatus('');
      if (ro) ro.disconnect();
      ro = new ResizeObserver(() => map && map.invalidateSize());
      ro.observe(container);
    }

    // 启动：有 url 先读元数据；只有 tileUrl 则直接建图
    if (opts.url) {
      arcgisJson(opts.url, opts.token).then(meta => {
        if (destroyed) return;
        if (meta && meta.error) throw Error(meta.error.message || '服务返回错误');
        initMap(meta);
      }).catch(err => {
        if (destroyed) return;
        // 元数据读不到也允许用默认/手动参数建图
        setStatus('元数据读取失败（' + err.message + '），按默认参数建图', true);
        initMap(null);
      });
    } else {
      initMap(null);
    }

    return {
      get map() { return map; },
      get tileLayer() { return tileLayer; },
      get pois() { return pois.slice(); },
      // 运行时更换瓦片地址（例如令牌刷新后附上新 token），重置错误计数并重绘瓦片。
      // 只替换底图瓦片层；poiLayer 独立挂在同一张 Leaflet 地图上，POI 标记与搜索不受影响。
      setTileUrl(url) {
        if (url) opts.tileUrl = url;
        if (tileLayer) { tileErr = 0; setStatus(''); tileLayer.setUrl(buildTileUrl()); }
      },
      // 运行时更新底图来源标注（降级到默认瓦片时替换为降级底图署名）。
      setAttribution(text) {
        const prev = opts.attribution;
        opts.attribution = text || '';
        if (!tileLayer) return;
        tileLayer.options.attribution = opts.attribution;
        if (map && map.attributionControl) {
          if (prev) map.attributionControl.removeAttribution(prev);
          if (opts.attribution) map.attributionControl.addAttribution(opts.attribution);
        }
      },
      // 供上层 wrapper 汇报令牌/连接状态；text 为空时隐藏状态条。
      setStatus(text, isError) { setStatus(text || '', !!isError); },
      setCenter(lon, lat, zoom) { map && map.setView([lat, lon], zoom != null ? zoom : map.getZoom()); },
      zoomIn() { map && map.zoomIn(); },
      zoomOut() { map && map.zoomOut(); },
      addPoi,
      selectByName(name) { const p = pois.find(q => q.name === name); if (p) select(p); return !!p; },
      select,
      resize() { map && map.invalidateSize(); },
      convert: { gcj02ToWgs84, bd09ToWgs84 },
      destroy() {
        if (destroyed) return; destroyed = true;
        events.abort(); if (ro) ro.disconnect();
        if (map) { map.remove(); map = null; }
        root.remove(); status.remove();
      }
    };
  };

  UI.tileMap.convert = { gcj02ToWgs84, bd09ToWgs84 };
})(window.CockpitUI = window.CockpitUI || {});

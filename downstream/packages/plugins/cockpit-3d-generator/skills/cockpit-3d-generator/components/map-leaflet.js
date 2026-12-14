/* Leaflet CPU 兜底引擎。依赖 Leaflet（window.L）+ css。无 GPU 也能跑。
   接 ArcGIS 缓存瓦片（L.tileLayer，<img> 加载，无需 CORS）+ POI（circleMarker）+ 搜索。 */
;(function (UI) {
  'use strict';
  UI._mapEngines.leaflet = {
    create(container, opts, util, conv) {
      const L = window.L;
      if (!L) throw Error('请先内联 Leaflet（window.L）');
      container.style.position = container.style.position || 'relative';
      container.style.background = opts.background;
      const root = document.createElement('div'); root.style.cssText = 'position:absolute;inset:0';
      container.appendChild(root);
      const status = document.createElement('div');
      status.style.cssText = 'position:absolute;left:12px;bottom:12px;z-index:1000;padding:6px 12px;border-radius:8px;font:12px/1.5 system-ui,"Microsoft YaHei",sans-serif;color:#cfe3ff;background:rgba(8,16,32,.82);border:1px solid rgba(120,170,255,.3);max-width:80%;pointer-events:none';
      container.appendChild(status);
      const set_status = (t, err) => { status.textContent = t; status.style.display = t ? '' : 'none'; status.style.color = err ? '#ffd7d7' : '#cfe3ff'; };

      const pois = [];
      let map = null, poiLayer = null, ro = null, destroyed = false;
      function select(p) {
        pois.forEach(q => q._m && q._m.setStyle({ fillColor: q === p ? '#fde047' : '#38bdf8', radius: q === p ? 9 : 7 }));
        if (p && map) map.panTo([p.lat, p.lon]);
        opts.onSelect && opts.onSelect(p);
      }
      function marker(p) {
        const m = L.circleMarker([p.lat, p.lon], { radius: 7, color: '#eaf6ff', weight: 1.5, fillColor: '#38bdf8', fillOpacity: .9 });
        m.bindTooltip(p.name, { direction: 'top', offset: [0, -6] });
        m.on('click', () => select(p)); p._m = m; return m;
      }
      function addPoi(input) { (Array.isArray(input) ? input : [input]).forEach(raw => { const p = util.normalizePoi(raw, conv); if (!p) return; pois.push(p); if (poiLayer) poiLayer.addLayer(marker(p)); }); return pois.length; }

      function build(meta) {
        const ti = meta && meta.tileInfo;
        const wkid = (ti && ti.spatialReference && (ti.spatialReference.latestWkid || ti.spatialReference.wkid)) || (meta && meta.spatialReference && (meta.spatialReference.latestWkid || meta.spatialReference.wkid));
        const w = Number(wkid);
        const crs = opts.crs || ([4326, 4490, 4610].includes(w) ? L.CRS.EPSG4326 : L.CRS.EPSG3857);
        const lods = ti && ti.lods ? ti.lods.map(l => l.level) : null;
        const minZoom = opts.minZoom != null ? opts.minZoom : (lods ? Math.min(...lods) : 0);
        const maxZoom = opts.maxZoom != null ? opts.maxZoom : (lods ? Math.max(...lods) : 18);
        map = L.map(root, { crs, minZoom, maxZoom, zoomSnap: .5, attributionControl: true });
        map.attributionControl.setPrefix('');
        const tileUrl = opts.tileUrl || (opts.url.replace(/\/$/, '') + '/tile/{z}/{y}/{x}' + (opts.token ? '?token=' + encodeURIComponent(opts.token) : ''));
        const tl = L.tileLayer(tileUrl, { minZoom, maxZoom, maxNativeZoom: maxZoom, attribution: opts.attribution || (meta && meta.copyrightText) || 'ArcGIS Server', crossOrigin: false });
        let te = 0; tl.on('tileerror', () => { if (++te === 3) set_status('部分瓦片加载失败，检查地址/权限/坐标系', true); });
        tl.on('load', () => { if (!te) set_status(''); });
        tl.addTo(map);
        poiLayer = L.layerGroup().addTo(map);
        addPoi(opts.poi || []);
        if (opts.search) {
          const C = L.Control.extend({ onAdd() {
            const box = L.DomUtil.create('div'); box.style.cssText = 'display:flex;gap:6px;background:rgba(8,16,32,.9);border:1px solid rgba(120,170,255,.35);border-radius:8px;padding:5px 8px';
            const input = L.DomUtil.create('input', '', box); input.type = 'search'; input.placeholder = '搜索 POI…'; input.style.cssText = 'width:150px;background:transparent;border:0;outline:0;color:#eaf2ff;font:13px system-ui,"Microsoft YaHei",sans-serif';
            const btn = L.DomUtil.create('button', '', box); btn.textContent = '定位'; btn.type = 'button'; btn.style.cssText = 'background:#1d4ed8;color:#fff;border:0;border-radius:6px;padding:3px 10px;cursor:pointer;font:12px system-ui';
            const go = () => { const kw = input.value.trim().toLowerCase(); if (!kw) return; const p = pois.find(q => q.name.toLowerCase().includes(kw)); if (p) select(p); else set_status('未找到：' + input.value.trim(), true); };
            btn.addEventListener('click', go); input.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
            L.DomEvent.disableClickPropagation(box); L.DomEvent.disableScrollPropagation(box); return box;
          } });
          map.addControl(new C({ position: 'topright' }));
        }
        if (opts.center) map.setView([opts.center[1], opts.center[0]], opts.zoom != null ? opts.zoom : Math.min(12, maxZoom));
        else if (meta && meta.fullExtent) {
          const e = meta.fullExtent;
          const sw = crs === L.CRS.EPSG4326 ? [e.ymin, e.xmin] : util.mercToLonLat(e.xmin, e.ymin).reverse();
          const ne = crs === L.CRS.EPSG4326 ? [e.ymax, e.xmax] : util.mercToLonLat(e.xmax, e.ymax).reverse();
          try { map.fitBounds([sw, ne], { padding: [20, 20] }); } catch (_) { map.setView([22.8, 108.3], 10); }
        } else map.setView([22.8, 108.3], 10);
        set_status('');
        ro = new ResizeObserver(() => map && map.invalidateSize()); ro.observe(container);
      }

      if (opts.url) util.arcgisJson(opts.url, opts.token).then(m => { if (!destroyed) build(m && m.error ? null : m); }).catch(() => { if (!destroyed) { set_status('元数据读取失败，按默认建图', true); build(null); } });
      else build(null);

      return {
        get native() { return map; }, pois,
        setCenter(lon, lat, zoom) { map && map.setView([lat, lon], zoom != null ? zoom : map.getZoom()); },
        zoomIn() { map && map.zoomIn(); }, zoomOut() { map && map.zoomOut(); },
        addPoi, select, selectByName(name) { const p = pois.find(q => q.name === name); if (p) select(p); return !!p; },
        resize() { map && map.invalidateSize(); },
        destroy() { destroyed = true; if (ro) ro.disconnect(); if (map) { map.remove(); map = null; } root.remove(); status.remove(); }
      };
    }
  };
})(window.CockpitUI = window.CockpitUI || {});

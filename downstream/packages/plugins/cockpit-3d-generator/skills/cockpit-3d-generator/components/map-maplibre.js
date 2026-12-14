/* MapLibre 主引擎（GPU）。依赖 maplibre-gl v5 UMD（window.maplibregl）+ css。
   接 ArcGIS 缓存瓦片（raster source）+ GeoJSON POI（circle/symbol，自动标注避让）+ 可选 3D 倾斜。
   注意：MapLibre 栅格瓦片需服务端 CORS 或同源；无 CORS 的内网服务请用 leaflet/esri 档。 */
;(function (UI) {
  'use strict';
  UI._mapEngines.maplibre = {
    create(container, opts, util, conv) {
      const ML = window.maplibregl;
      if (!ML) throw Error('请先内联 maplibre-gl（window.maplibregl）');
      container.style.position = container.style.position || 'relative';
      container.style.background = opts.background;
      const tileUrl = opts.tileUrl || (opts.url.replace(/\/$/, '') + '/tile/{z}/{y}/{x}' + (opts.token ? '?token=' + encodeURIComponent(opts.token) : ''));
      const style = {
        version: 8,
        sources: { basemap: { type: 'raster', tiles: [tileUrl], tileSize: 256, attribution: opts.attribution || 'ArcGIS Server' } },
        layers: [{ id: 'basemap', type: 'raster', source: 'basemap' }]
      };
      const map = new ML.Map({
        container, style,
        center: opts.center || [108.3, 22.8], zoom: opts.zoom != null ? opts.zoom : 10,
        minZoom: opts.minZoom != null ? opts.minZoom : 0, maxZoom: opts.maxZoom != null ? opts.maxZoom : 18,
        attributionControl: false, dragRotate: !!opts.basemap3D, pitchWithRotate: !!opts.basemap3D,
        preserveDrawingBuffer: true
      });
      map.addControl(new ML.AttributionControl({ compact: true }));
      map.addControl(new ML.NavigationControl({ visualizePitch: !!opts.basemap3D }), 'top-left');
      if (opts.basemap3D) map.setPitch(45);

      const pois = [];
      let selectedId = -1, ready = false;
      const fc = () => ({ type: 'FeatureCollection', features: pois.map((p, i) => ({ type: 'Feature', id: i, geometry: { type: 'Point', coordinates: [p.lon, p.lat] }, properties: { name: p.name, id: i } })) });

      function refresh() { if (ready) map.getSource('poi').setData(fc()); }
      function select(p) {
        const i = pois.indexOf(p);
        if (selectedId >= 0) map.setFeatureState({ source: 'poi', id: selectedId }, { selected: false });
        selectedId = i;
        if (i >= 0) { map.setFeatureState({ source: 'poi', id: i }, { selected: true }); map.easeTo({ center: [p.lon, p.lat] }); }
        opts.onSelect && opts.onSelect(p);
      }

      map.on('load', () => {
        map.addSource('poi', { type: 'geojson', data: fc(), promoteId: 'id' });
        map.addLayer({ id: 'poi-circles', type: 'circle', source: 'poi', paint: {
          'circle-radius': ['case', ['boolean', ['feature-state', 'selected'], false], 9, 7],
          'circle-color': ['case', ['boolean', ['feature-state', 'selected'], false], '#fde047', '#38bdf8'],
          'circle-stroke-color': '#eaf6ff', 'circle-stroke-width': 1.5 } });
        map.addLayer({ id: 'poi-labels', type: 'symbol', source: 'poi', layout: {
          'text-field': ['get', 'name'], 'text-size': 12, 'text-offset': [0, 1.3], 'text-allow-overlap': false, 'text-ignore-placement': false },
          paint: { 'text-color': '#eaf2ff', 'text-halo-color': '#0a1628', 'text-halo-width': 1.2 } });
        ready = true;
        (opts.poi || []).forEach(raw => { const p = util.normalizePoi(raw, conv); if (p) pois.push(p); });
        refresh();
        map.on('click', 'poi-circles', e => { const f = e.features && e.features[0]; if (f) select(pois[f.properties.id]); });
        map.on('mouseenter', 'poi-circles', () => map.getCanvas().style.cursor = 'pointer');
        map.on('mouseleave', 'poi-circles', () => map.getCanvas().style.cursor = '');
        if (opts.search) addSearch();
      });

      function addSearch() {
        const box = document.createElement('div');
        box.className = 'maplibregl-ctrl';
        box.style.cssText = 'display:flex;gap:6px;background:rgba(8,16,32,.9);border:1px solid rgba(120,170,255,.35);border-radius:8px;padding:5px 8px;margin:10px';
        const input = document.createElement('input');
        input.type = 'search'; input.placeholder = '搜索 POI…';
        input.style.cssText = 'width:150px;background:transparent;border:0;outline:0;color:#eaf2ff;font:13px system-ui,"Microsoft YaHei",sans-serif';
        const btn = document.createElement('button');
        btn.textContent = '定位'; btn.type = 'button';
        btn.style.cssText = 'background:#1d4ed8;color:#fff;border:0;border-radius:6px;padding:3px 10px;cursor:pointer;font:12px system-ui';
        function go() { const kw = input.value.trim().toLowerCase(); if (!kw) return; const p = pois.find(q => q.name.toLowerCase().includes(kw)); if (p) select(p); }
        btn.addEventListener('click', go);
        input.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
        box.appendChild(input); box.appendChild(btn);
        map.addControl({ onAdd: () => box, onRemove: () => box.remove() }, 'top-right');
      }

      return {
        native: map, pois,
        setCenter(lon, lat, zoom) { map.easeTo({ center: [lon, lat], zoom: zoom != null ? zoom : map.getZoom() }); },
        zoomIn() { map.zoomIn(); }, zoomOut() { map.zoomOut(); },
        addPoi(input) { (Array.isArray(input) ? input : [input]).forEach(raw => { const p = util.normalizePoi(raw, conv); if (p) pois.push(p); }); refresh(); return pois.length; },
        select, selectByName(name) { const p = pois.find(q => q.name === name); if (p) select(p); return !!p; },
        resize() { map.resize(); },
        destroy() { map.remove(); }
      };
    }
  };
})(window.CockpitUI = window.CockpitUI || {});

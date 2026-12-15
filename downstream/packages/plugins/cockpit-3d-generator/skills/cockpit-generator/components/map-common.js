/* 2D / 3D 共用的行政区投影、标签和选择状态。 */
;(function (UI) {
  'use strict';

  const validPoint = p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]);
  const samePoint = (a, b) => a[0] === b[0] && a[1] === b[1];

  function cleanRing(line) {
    if (!Array.isArray(line) || !line.every(validPoint)) return [];
    const ring = line.filter((p, i) => !i || !samePoint(p, line[i - 1]));
    if (ring.length && samePoint(ring[0], ring[ring.length - 1])) ring.pop();
    return ring;
  }

  // 水平扫描线以奇偶规则分出内部区间，在凹多边形和孔洞上也能找到面内锚点。
  function anchor(polygon, suggested) {
    const ys = polygon[0].map(p => p[1]);
    let low = Infinity, high = -Infinity, best = 0, result = polygon[0][0];
    for (const y of ys) { low = Math.min(low, y); high = Math.max(high, y); }
    for (let k = 0; k <= 20; k++) {
      if (!k && !suggested) continue;
      const y = k ? low + (high - low) * (k - 0.5) / 20 : suggested[1];
      const xs = [];
      for (const ring of polygon) {
        let a = ring[ring.length - 1];
        for (const b of ring) {
          if ((a[1] > y) !== (b[1] > y)) {
            xs.push(a[0] + (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]));
          }
          a = b;
        }
      }
      xs.sort((a, b) => a - b);
      for (let j = 1; j < xs.length; j += 2) {
        const x = xs[j - 1], end = xs[j];
        if (!k && suggested[0] > x && suggested[0] < end) return suggested;
        const score = (end - x) * (1 - Math.abs(y - (low + high) / 2) / (high - low));
        if (score > best) { best = score; result = [(end + x) / 2, y]; }
      }
    }
    return result;
  }

  function area(ring) {
    let sum = 0, a = ring[ring.length - 1];
    for (const b of ring) { sum += a[0] * b[1] - b[0] * a[1]; a = b; }
    return Math.abs(sum) / 2;
  }

  function prepare({ geoJSON, values = {} }) {
    if (!Array.isArray(geoJSON?.features)) throw new TypeError('geoJSON 需要 FeatureCollection');
    const regions = [];
    let west = Infinity, south = Infinity, east = -Infinity, north = -Infinity;
    let min = Infinity, max = -Infinity;
    for (const feature of geoJSON.features) {
      const g = feature?.geometry, props = feature?.properties || {};
      const polygons = [];
      const parts = g?.type === 'Polygon' ? [g.coordinates] : g?.type === 'MultiPolygon' ? g.coordinates : [];
      for (const part of parts || []) {
        if (!Array.isArray(part)) continue;
        const rings = part.map(cleanRing);
        if (!rings.length || rings.some(ring => ring.length < 3 || !area(ring))) continue;
        for (const [x, y] of rings[0]) {
          west = Math.min(west, x); east = Math.max(east, x);
          south = Math.min(south, y); north = Math.max(north, y);
        }
        polygons.push(rings);
      }
      if (!polygons.length) continue;
      const id = String(props.adcode ?? feature.id ?? props.name ?? regions.length);
      const name = String(props.name || id);
      const raw = values[id] ?? values[name];
      const value = Number.isFinite(raw) ? raw : null;
      if (value !== null) { min = Math.min(min, value); max = Math.max(max, value); }
      regions.push({ id, name, feature, polygons, value });
    }
    if (!regions.length) throw new RangeError('geoJSON 中没有可绘制的行政区多边形');
    const cx = (west + east) / 2, cy = (south + north) / 2;
    const cos = Math.cos(cy * Math.PI / 180);
    const width = (east - west) * cos, height = north - south;
    // 最长边统一为 1000 个场景单位，x 向东，y 向北。投影只处理城市、省域等局部范围。
    const scale = 1000 / Math.max(width, height);
    const project = ([x, y]) => [(x - cx) * scale * cos, (y - cy) * scale];
    for (const r of regions) {
      r.polygons = r.polygons.map(p => p.map(ring => ring.map(project)));
      const main = r.polygons.reduce((a, b) => area(a[0]) >= area(b[0]) ? a : b);
      const props = r.feature.properties || {};
      const point = props.centroid ?? props.center;
      r.anchor = anchor(main, validPoint(point) ? project(point) : null);
      r.weight = r.value === null ? 0 : max > min ? (r.value - min) / (max - min) : 0.5;
      r.color = r.value === null ? '#294b74' : `rgb(${Math.round(27 - 17 * r.weight)},${Math.round(72 + 68 * r.weight)},${Math.round(148 + 47 * r.weight)})`;
    }
    return { regions, width: width * scale, height: height * scale };
  }

  function mount(container, options = {}, use3D) {
    if (!container?.appendChild) throw new TypeError('请传入地图容器元素');
    const model = prepare(options);
    const { regions } = model;
    const find = key => key == null ? null : regions.find(r => r.id === String(key)) || regions.find(r => r.name === key);
    let selected = find(options.selected) || null, hover = null, focus = null;
    let view, observer, destroyed = false, width = 0, height = 0;
    const root = document.createElement('div');
    root.style.cssText = 'position:relative;width:100%;height:100%;overflow:hidden;isolation:isolate;user-select:none';
    root.setAttribute('role', 'group');
    root.setAttribute('aria-label', options.ariaLabel || '行政区划地图');
    const labels = new Map();
    for (const r of regions) {
      const el = document.createElement('button');
      el.type = 'button';
      el.dataset.region = r.id;
      el.textContent = r.name;
      el.title = r.value === null ? r.name : `${r.name} · ${r.value.toLocaleString('zh-CN')}`;
      el.setAttribute('aria-label', el.title);
      el.style.cssText = 'all:revert;position:absolute;left:0;top:0;box-sizing:border-box;min-width:24px;min-height:24px;margin:0;padding:2px 5px;border:0;border-radius:4px;white-space:nowrap;cursor:pointer;outline-offset:2px;letter-spacing:.02em;font:600 1em/1.3 system-ui,"Microsoft YaHei",sans-serif';
      labels.set(el, r);
      root.appendChild(el);
      r.label = el;
    }
    container.appendChild(root);

    // 标签保持屏幕字号，拥挤时优先显示焦点、悬停及选中区。未放下的标签仍可用 Tab 访问。
    function placeLabels() {
      const hot = focus || hover;
      const priority = r => r === hot ? 2 : r === selected ? 1 : 0;
      const placed = [];
      for (const r of [...regions].sort((a, b) => priority(b) - priority(a))) {
        const [x, y] = view.locate(r);
        const w = r.labelWidth, h = r.labelHeight;
        const left = Math.max(2, Math.min(width - w - 2, x - w / 2));
        let top = y - h / 2, fit = false;
        for (const dy of [0, -0.45, 0.45, -1, 1]) {
          top = Math.max(2, Math.min(height - h - 2, y - h / 2 + dy * h));
          if (placed.every(b => left + w < b.left || b.right < left || top + h <= b.top || b.bottom <= top)) {
            fit = true; break;
          }
        }
        if (fit) placed.push({ left, top, right: left + w, bottom: top + h });
        const style = r.label.style;
        style.opacity = fit ? '1' : '0';
        style.pointerEvents = fit ? 'auto' : 'none';
        style.transform = `translate(${Math.round(left)}px,${Math.round(top)}px)`;
      }
    }

    function draw() {
      if (destroyed) return;
      const hot = focus || hover;
      for (const r of regions) {
        const active = r === selected, over = r === hot;
        r.label.setAttribute('aria-pressed', String(active));
        const style = r.label.style;
        style.background = active ? '#e3fcff' : over ? '#092758' : 'transparent';
        style.color = active ? '#073567' : '#f1faff';
        style.boxShadow = active ? '0 0 0 1px #fff,0 2px 9px #06295d99' : 'none';
        style.textShadow = active ? 'none' : '0 1px 2px #00122e,0 0 5px #001a44,0 1px 8px #00122e';
        style.outline = focus === r ? '2px solid #fff' : '';
      }
      if (width && height) { view.draw(selected, hot); placeLabels(); }
    }

    function resize() {
      if (destroyed) return;
      width = root.clientWidth; height = root.clientHeight;
      if (!width || !height) return;
      root.style.fontSize = `${Math.min(17, Math.max(12, Math.min(width, height) / 36))}px`;
      for (const r of regions) { r.labelWidth = r.label.offsetWidth; r.labelHeight = r.label.offsetHeight; }
      try { view.resize(width, height); } catch (error) {
        if (view.mode === '3d') return fallback();
        throw error;
      }
      draw();
    }

    function fallback() {
      if (destroyed || view?.mode === '2d') return;
      view?.destroy();
      view = maps.svg(model);
      attach();
    }

    function attach() {
      root.dataset.mapMode = view.mode;
      view.element.setAttribute('aria-hidden', 'true');
      view.element.style.cssText = 'display:block;position:absolute;inset:0;width:100%;height:100%;filter:drop-shadow(0 6px 6px #00102f99) drop-shadow(0 0 12px #147fff44)';
      root.prepend(view.element);
      resize();
    }

    try {
      if (use3D && window.THREE) {
        try { view = use3D(model, fallback, placeLabels); } catch { view = null; }
      }
      if (!view) view = maps.svg(model);
      attach();
    } catch (error) {
      view?.destroy(); root.remove(); throw error;
    }

    const pick = e => labels.get(e.target) || view.pick(e) || null;
    function setHover(r) {
      if (r === hover) return;
      hover = r; root.style.cursor = r ? 'pointer' : ''; draw();
    }
    const events = new AbortController();
    const listen = (name, handler) => root.addEventListener(name, handler, { signal: events.signal });
    listen('pointermove', e => { if (e.pointerType !== 'touch') setHover(pick(e)); });
    listen('pointerleave', () => setHover(null));
    listen('focusin', e => { focus = e.target.matches(':focus-visible') ? labels.get(e.target) : null; draw(); });
    listen('focusout', () => { focus = null; draw(); });
    listen('click', e => {
      const r = pick(e);
      if (!r || destroyed) return;
      selected = r; draw(); options.onSelect?.(r.id, r.feature, r.value);
    });
    if (window.ResizeObserver) {
      observer = new ResizeObserver(resize);
      observer.observe(root);
    } else window.addEventListener('resize', resize);
    return {
      get mode() { return view.mode; },
      get selected() { return selected?.id ?? null; },
      select(key) {
        const r = find(key);
        if (destroyed || r === undefined) return false;
        selected = r; draw(); return true;
      },
      resize,
      destroy() {
        if (destroyed) return;
        destroyed = true;
        events.abort();
        observer?.disconnect();
        window.removeEventListener('resize', resize);
        view.destroy(); root.remove();
      }
    };
  }

  const maps = UI._maps = { mount };
})(window.CockpitUI = window.CockpitUI || {});

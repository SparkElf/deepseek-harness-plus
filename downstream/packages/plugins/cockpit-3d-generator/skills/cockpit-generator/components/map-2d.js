/* 依赖 map-common.js。每个行政区对应一条可交互的复合路径。 */
;(function (UI) {
  'use strict';
  let instance = 0;
  function node(tag, attributes = {}) {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [key, value] of Object.entries(attributes)) el.setAttribute(key, value);
    return el;
  }

  UI._maps.svg = model => {
    const svg = node('svg', { 'stroke-linejoin': 'round', 'fill-rule': 'evenodd' });
    const defs = node('defs');
    const shapes = new Map();
    const prefix = `cockpit-map-${++instance}-`;
    svg.appendChild(defs);

    function gradient(id, top, middle, base) {
      const fill = node('linearGradient', { id: prefix + id, x1: '24%', y1: '0%', x2: '64%', y2: '100%' });
      for (const [offset, color] of [['0%', top], ['48%', middle], ['100%', base]]) {
        fill.appendChild(node('stop', { offset, 'stop-color': color }));
      }
      defs.appendChild(fill);
      return `url(#${prefix}${id})`;
    }

    const selectedFill = gradient('selected', '#86f8ff', '#21cde7', '#1086d7');
    const hoverFill = gradient('hover', '#56baff', '#2889e5', '#1765bc');
    for (const [i, r] of model.regions.entries()) {
      const d = r.polygons.map(rings => rings.map(ring =>
        'M' + ring.map(([x, y]) => `${x},${-y}`).join('L') + 'Z'
      ).join('')).join('');
      const path = node('path', { d, 'data-region': r.id, 'vector-effect': 'non-scaling-stroke' });
      const title = node('title');
      title.textContent = r.label.title;
      path.appendChild(title);
      const fill = gradient(i, r.value === null ? '#335c88' : `hsl(${213 - r.weight * 17} 76% ${40 + r.weight * 8}%)`, r.color, r.value === null ? '#18365b' : `hsl(${217 - r.weight * 15} 82% ${24 + r.weight * 9}%)`);
      shapes.set(path, { region: r, fill });
      svg.appendChild(path);
    }
    let w, h, scale;
    return {
      mode: '2d', element: svg,
      resize(width, height) {
        w = width; h = height;
        scale = Math.min(w / model.width, h / model.height) * 0.92;
        svg.setAttribute('viewBox', `${-w / scale / 2} ${-h / scale / 2} ${w / scale} ${h / scale}`);
      },
      locate({ anchor: [x, y] }) { return [w / 2 + x * scale, h / 2 - y * scale]; },
      pick(event) { return shapes.get(event.target)?.region; },
      draw(selected, hot) {
        let current, hovered;
        for (const [path, { region, fill }] of shapes) {
          const active = region === selected, over = region === hot;
          path.setAttribute('fill', active ? selectedFill : over ? hoverFill : fill);
          path.setAttribute('stroke', active ? '#d9ffff' : over ? '#c1edff' : '#73bff5');
          path.setAttribute('stroke-width', active ? 2.35 : over ? 1.85 : 1.15);
          path.style.filter = active ? 'drop-shadow(0 0 9px #18e4ff99)' : '';
          if (active) current = path;
          if (over) hovered = path;
        }
        // 将高亮轮廓放在相邻区域共享的边界之上。
        if (hovered && hovered !== svg.lastChild) svg.appendChild(hovered);
        if (current && current !== svg.lastChild) svg.appendChild(current);
      },
      destroy() { svg.remove(); }
    };
  };
  UI.map2D = (container, options) => UI._maps.mount(container, options);
})(window.CockpitUI);

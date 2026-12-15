/* Three.js r128。先加载 map-common.js、map-2d.js，以便无 WebGL 时继续显示同一份地图。 */
;(function (UI) {
  'use strict';

  // 每个顶点沿轮廓的法线排四个点。中间为亮边，两侧渐隐，线宽不受 WebGL 的 1px 限制。
  function ribbon(T, polygons, halfWidth) {
    const xyz = [], colors = [], indices = [];
    for (const polygon of polygons) {
      for (const ring of polygon) {
        const start = xyz.length / 3, n = ring.length;
        for (let i = 0; i < n; i++) {
          const [x, y] = ring[i], prev = ring[(i + n - 1) % n], next = ring[(i + 1) % n];
          const dx = next[0] - prev[0], dy = next[1] - prev[1];
          const s = halfWidth / (Math.hypot(dx, dy) || 1);
          for (const side of [-3, -1, 1, 3]) {
            xyz.push(x - dy * s * side, y + dx * s * side, 0);
            colors.push(1, 1, 1, Math.abs(side) === 1 ? 1 : 0);
          }
          for (let j = 0; j < 3; j++) {
            const a = start + 4 * i + j, b = start + 4 * ((i + 1) % n) + j;
            indices.push(a, b, a + 1, b, b + 1, a + 1);
          }
        }
      }
    }
    const geometry = new T.BufferGeometry();
    geometry.setAttribute('position', new T.Float32BufferAttribute(xyz, 3));
    geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 4));
    geometry.setIndex(indices);
    return geometry;
  }

  function createScene(model, fallback, placeLabels) {
    const T = window.THREE;
    const canvas = document.createElement('canvas');
    const settings = { alpha: true, antialias: true };
    const context = canvas.getContext('webgl2', settings) || canvas.getContext('webgl', settings);
    if (!context) return null;

    const renderer = new T.WebGLRenderer({ canvas, context, ...settings });
    const scene = new T.Scene();
    const camera = new T.OrthographicCamera(-1, 1, 1, -1, 1, 4000);
    const ray = new T.Raycaster(), pointer = new T.Vector2();
    const blocks = [], surfaces = [];
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    let width, height, frame = 0, disposed = false, first = true;
    const key = new T.DirectionalLight(0xf3fcff, 0.98);

    function destroy() {
      if (disposed) return;
      disposed = true;
      cancelAnimationFrame(frame);
      canvas.removeEventListener('webglcontextlost', fallback);
      scene.traverse(object => {
        object.geometry?.dispose();
        if (Array.isArray(object.material)) object.material.forEach(m => m.dispose());
        else object.material?.dispose();
      });
      for (const { r } of blocks) delete r.block;
      key.shadow.dispose();
      renderer.dispose();
      if (!context.isContextLost()) renderer.forceContextLoss();
      canvas.remove();
    }

    try {
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = T.PCFSoftShadowMap;
      key.position.set(-540, 1120, 570);
      key.castShadow = true;
      key.shadow.mapSize.set(1024, 1024);
      Object.assign(key.shadow.camera, { left: -760, right: 760, bottom: -760, top: 760, near: 10, far: 2400 });
      key.shadow.camera.updateProjectionMatrix();
      key.shadow.normalBias = 0.9;
      key.shadow.bias = -0.00025;
      const rim = new T.DirectionalLight(0x86dfff, 0.42);
      rim.position.set(620, 420, -660);
      scene.add(new T.HemisphereLight(0xd6ebff, 0x4367ae, 0.48), key, rim);
      camera.position.set(0, 1220, 1040);
      camera.lookAt(0, 40, 0);
      camera.updateMatrixWorld();

      const points = ring => ring.map(([x, y]) => new T.Vector2(x, y));
      for (const r of model.regions) {
        const shapes = r.polygons.map(([outer, ...holes]) => {
          const shape = new T.Shape(points(outer));
          for (const hole of holes) shape.holes.push(new T.Path(points(hole)));
          return shape;
        });
        const depth = r.value === null ? 25 + (blocks.length % 3) * 2 : 31 + 34 * r.weight;
        const geometry = new T.ExtrudeGeometry(shapes, {
          depth, steps: 1, bevelEnabled: true, bevelThickness: 0.75, bevelSize: 0.35, bevelSegments: 1
        });
        // 让侧壁在底部渐暗，顶面从西北向东南缓慢过渡。
        const pos = geometry.attributes.position, shades = new Float32Array(pos.count * 3);
        for (let i = 0; i < pos.count; i++) {
          const light = (0.35 + 0.65 * Math.max(0, pos.getZ(i) / depth)) *
            (0.94 + 0.00027 * (pos.getY(i) - pos.getX(i)));
          shades.set([light, light, light], i * 3);
        }
        geometry.setAttribute('color', new T.BufferAttribute(shades, 3));
        const top = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.73, metalness: 0.06 });
        const wall = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.13 });
        const body = new T.Mesh(geometry, [top, wall]);
        body.castShadow = body.receiveShadow = true;
        body.userData.region = r;
        const edge = new T.Mesh(new T.BufferGeometry(), new T.MeshBasicMaterial({
          vertexColors: true, transparent: true, depthWrite: false, side: T.DoubleSide
        }));
        edge.position.z = depth + 1.3;
        const group = new T.Group();
        group.rotation.x = -Math.PI / 2;
        group.add(body, edge);
        scene.add(group);
        surfaces.push(body);
        const block = { r, group, depth, top, wall, edge, target: 0 };
        blocks.push(block);
        r.block = block;
      }
    } catch (error) { destroy(); throw error; }

    function render() {
      if (disposed) return;
      frame = 0;
      let moving = false;
      for (const { group, target } of blocks) {
        const dy = target - group.position.y;
        if (first || reduced?.matches || Math.abs(dy) < 0.2) group.position.y = target;
        else { group.position.y += dy * 0.26; moving = true; }
      }
      first = false;
      try { renderer.render(scene, camera); } catch { fallback(); return; }
      if (moving) frame = requestAnimationFrame(() => { render(); if (!disposed) placeLabels(); });
    }

    canvas.addEventListener('webglcontextlost', fallback);
    return {
      mode: '3d', element: canvas, destroy,
      resize(w, h) {
        const ratio = Math.min(window.devicePixelRatio || 1, 2);
        if (w === width && h === height && renderer.getPixelRatio() === ratio) return;
        width = w; height = h;
        const scale = Math.min(w / model.width, h / (model.height * 0.751 + 76)) * 0.925;
        camera.left = -(camera.right = width / (2 * scale));
        camera.bottom = -(camera.top = height / (2 * scale));
        camera.updateProjectionMatrix();
        renderer.setPixelRatio(ratio);
        renderer.setSize(width, height, false);
        for (const { r, edge } of blocks) {
          edge.geometry.dispose();
          edge.geometry = ribbon(T, r.polygons, 0.6 / scale);
        }
      },
      draw(selected, hot) {
        canvas.title = hot?.label.title || '';
        for (const b of blocks) {
          const active = b.r === selected, over = b.r === hot;
          b.target = active ? 25 : over ? 12 : 0;
          b.top.color.set(active ? '#16bdd6' : over ? '#338eda' : b.r.color);
          b.top.emissive.set(active ? '#05364e' : over ? '#08234a' : '#030b1b');
          b.wall.color.set(active ? '#116ea7' : over ? '#185d99' : '#163e79');
          b.edge.material.color.set(active ? '#ccffff' : over ? '#9de9ff' : '#4a92cd');
        }
        if (frame) cancelAnimationFrame(frame);
        render();
      },
      locate(r) {
        const { depth, group } = r.block;
        const p = new T.Vector3(r.anchor[0], depth + group.position.y, -r.anchor[1]).project(camera);
        return [(1 + p.x) * width / 2, (1 - p.y) * height / 2];
      },
      pick(event) {
        const rect = canvas.getBoundingClientRect();
        if (!rect.width || !rect.height) return null;
        pointer.set((event.clientX - rect.left) * 2 / rect.width - 1, 1 - (event.clientY - rect.top) * 2 / rect.height);
        ray.setFromCamera(pointer, camera);
        return ray.intersectObjects(surfaces, false)[0]?.object.userData.region;
      }
    };
  }

  UI.map3D = (container, options) => UI._maps.mount(container, options, createScene);
})(window.CockpitUI);

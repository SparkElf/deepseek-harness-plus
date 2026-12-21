/* 万相驾驶舱默认底图组件：南宁市局矢量瓦片地图（EPSG:4490 / CGCS2000 经纬度）。
   依赖 Leaflet（window.L）+ components/tile-map.js（CockpitUI.tileMap）。
   注册 CockpitUI.nanningMap(container, options)：默认即接南宁市局地图服务，自动获取 / 缓存 /
   过期前续期令牌；南宁底图不可用（令牌拉不到 / 瓦片连续失败 / 内网不可达）时才降级到默认瓦片
   图层（fallbackTileUrl / fallbackUrl，留空用内置离线网格瓦片）。POI 图层与搜索由 tile-map 独立
   维护，降级前后都保留且可点。所有地址与参数可用 options 覆盖；显式 token 跳过自动获取。
   可选预览见 examples/nanning_default_map_preview.html。 */
;(function (UI) {
  'use strict';

  function offlineTileUrl(background) {
    const bg = /^#[0-9a-fA-F]{3,8}$/.test(String(background || '')) ? background : '#0a1628';
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256">'
      + '<rect width="256" height="256" fill="' + bg + '"/>'
      + '<path d="M0 0H256M0 64H256M0 128H256M0 192H256M0 0V256M64 0V256M128 0V256M192 0V256" stroke="#16365f" stroke-width="1" opacity="0.55"/>'
      + '<path d="M0 0H256V256H0Z" fill="none" stroke="#1d4a7a" stroke-width="1" opacity="0.6"/>'
      + '</svg>';
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }

  // 南宁市局地图服务默认值（内网 71.30.82.91:8095）。拷贝一份供外部只读查看。
  const DEFAULTS = {
    baseUrl: 'http://71.30.82.91:8095',
    tokenPath: '/getToken/apidemo/71.30.82.91?type=1&days=15',
    tilePath: '/server/apim/getTile/arcgis/nnvector/tile/{z}/{y}/{x}',
    tokenUrl: '',            // 可选：完整令牌地址，覆盖 baseUrl + tokenPath
    tileUrl: '',             // 可选：完整瓦片模板，覆盖 baseUrl + tilePath（可用 {token} 占位）
    token: '',               // 可选：显式令牌，传入即跳过自动获取与续期
    crs: 'EPSG:4490',        // TileMap 的 pickCRS 将 4490 映射到 L.CRS.EPSG4326（同为 LonLat 投影）
    center: [108.3664, 22.8177], // [经度, 纬度]，与 tileMap 约定一致
    zoom: 10,
    minZoom: 3,
    maxZoom: 18,
    attribution: '南宁市局',
    convert: 'wgs84',
    poi: [],
    search: true,
    background: '#0a1628',
    refreshSkewMs: 60000,    // 过期前 60 秒提前续期
    tokenTimeout: 6000,      // 令牌请求超时（毫秒）
    refreshCooldownMs: 30000, // 瓦片错误触发的令牌刷新最小间隔
    // 降级底图：留空时由 tile-map 渲染内置离线网格瓦片（零外网）；也可指向内网默认瓦片服务
    fallbackTileUrl: '',
    fallbackUrl: '',         // 可选：ArcGIS MapServer 基址，自动拼 /tile/{z}/{y}/{x}
    fallbackToken: '',
    fallbackAttribution: '默认底图',
    fallbackNotice: '南宁市局底图不可用，已切换到默认瓦片底图',
    onFallback: null
  };

  const joinPath = (base, path) => String(base || '').replace(/\/+$/, '') + '/' + String(path || '').replace(/^\/+/, '');
  const errorMessage = err => (err && (err.message || err.name)) || String(err);

  function withToken(template, token) {
    const url = String(template || '');
    const t = token == null ? '' : String(token);
    if (url.indexOf('{token}') >= 0) return url.replace(/\{token\}/g, encodeURIComponent(t));
    if (!t) return url;
    return url + (url.indexOf('?') >= 0 ? '&' : '?') + 'token=' + encodeURIComponent(t);
  }

  // ---- 令牌响应解析：纯文本 JWT / JSON {token} / {data:{token}} / {data:"..."} / {access_token} ----
  const stripQuotes = s => String(s || '').trim().replace(/^["']+|["']+$/g, '').trim();
  const looksLikeJwt = s => /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(s);
  function pickToken(obj) {
    if (!obj || typeof obj !== 'object') return '';
    for (const key of ['token', 'access_token', 'accessToken', 'access_token_value', 'jwt']) {
      if (typeof obj[key] === 'string' && obj[key].trim()) return obj[key].trim();
    }
    return '';
  }
  function parseTokenResponse(text) {
    let raw = typeof text === 'string' ? text.replace(/^\uFEFF/, '').trim() : '';
    if (!raw) return '';
    const unquoted = stripQuotes(raw).replace(/^Bearer\s+/i, '').trim();
    if (looksLikeJwt(unquoted)) return unquoted;
    let json;
    try { json = JSON.parse(raw); } catch (_) { json = undefined; }
    if (json !== undefined) {
      let token = '';
      if (typeof json === 'string') token = stripQuotes(json);
      else {
        token = pickToken(json);
        if (!token && json && typeof json.data === 'string') token = stripQuotes(json.data);
        if (!token && json && json.data && typeof json.data === 'object') token = pickToken(json.data);
        if (!token && json && json.result && typeof json.result === 'object') token = pickToken(json.result);
      }
      token = stripQuotes(token).replace(/^Bearer\s+/i, '').trim();
      return /[<>]/.test(token) ? '' : token;
    }
    // 非 JSON：仅接受纯文本令牌；以 { / [ 开头却解析失败视为坏响应，HTML 错误页拒收
    if (/^[\[{]/.test(raw) || /[<>]/.test(unquoted)) return '';
    return unquoted;
  }

  // JWT payload.exp（秒）→ 毫秒时间戳；解析失败返回 0（未知过期时间）
  function decodeJwtExpiry(token) {
    const parts = String(token || '').split('.');
    if (parts.length < 2) return 0;
    try {
      const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      const pad = b64 + '==='.slice((b64.length + 3) % 4);
      const bin = atob(pad);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const payload = JSON.parse(new TextDecoder().decode(bytes));
      const exp = Number(payload && payload.exp);
      return Number.isFinite(exp) && exp > 0 ? exp * 1000 : 0;
    } catch (_) {
      return 0;
    }
  }

  // ---- 令牌缓存：按令牌地址共享，缓存 token + expiresAt，并发请求去重 ----
  const tokenCache = new Map(); // tokenUrl -> { token, expiresAt, fetchedAt, pending, lastError }
  function cacheEntry(url) {
    let entry = tokenCache.get(url);
    if (!entry) { entry = { token: '', expiresAt: 0, fetchedAt: 0, pending: null, lastError: null }; tokenCache.set(url, entry); }
    return entry;
  }
  function isFresh(entry, skewMs) {
    if (!entry || !entry.token) return false;
    if (!entry.expiresAt) return true; // 非 JWT 或解析不到 exp：按可用处理，失效由瓦片错误兜底
    return Date.now() < entry.expiresAt - Math.max(0, skewMs);
  }
  function fetchToken(url, timeoutMs) {
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    let timer = null;
    const limit = Number(timeoutMs) > 0 ? Number(timeoutMs) : 6000;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        if (ctrl) { try { ctrl.abort(); } catch (_) { /* ignore */ } }
        reject(new Error('获取地图令牌超时'));
      }, limit);
    });
    const request = Promise.resolve().then(() => fetch(url, {
      method: 'GET', cache: 'no-store', credentials: 'omit', signal: ctrl ? ctrl.signal : undefined
    })).then(res => {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.text();
    }).then(text => {
      const token = parseTokenResponse(text);
      if (!token) throw new Error('地图令牌响应格式无法识别');
      return { token, expiresAt: decodeJwtExpiry(token) };
    });
    return Promise.race([request, timeout]).finally(() => clearTimeout(timer));
  }
  function requestToken(url, timeoutMs, force, skewMs) {
    const entry = cacheEntry(url);
    if (!force && isFresh(entry, skewMs)) return Promise.resolve(entry);
    if (entry.pending) return entry.pending;
    const pending = fetchToken(url, timeoutMs).then(res => {
      entry.token = res.token;
      entry.expiresAt = res.expiresAt || 0;
      entry.fetchedAt = Date.now();
      entry.lastError = null;
      return entry;
    }, err => {
      entry.lastError = err;
      throw err;
    }).finally(() => { if (entry.pending === pending) entry.pending = null; });
    entry.pending = pending;
    return pending;
  }

  function resolveCrs(crs, L) {
    if (crs == null || crs === '' || crs === 'EPSG:4490' || crs === 'EPSG:4326' || Number(crs) === 4490 || Number(crs) === 4326) {
      return L.CRS.EPSG4326; // EPSG:4490（CGCS2000 经纬度）与 EPSG:4326 的 LonLat 投影 / 变换完全一致
    }
    return crs;
  }

  UI.nanningMap = function (container, options) {
    if (!container) throw Error('请传入地图容器');
    const L = window.L;
    if (!L) throw Error('请先内联 Leaflet（window.L）');
    if (!UI.tileMap) throw Error('请先内联 components/tile-map.js（CockpitUI.tileMap）');

    const opts = Object.assign({}, DEFAULTS, options || {});
    const baseUrl = String(opts.baseUrl || '').replace(/\/+$/, '');
    const tokenUrl = opts.tokenUrl ? String(opts.tokenUrl) : joinPath(baseUrl, opts.tokenPath);
    const tileTemplate = opts.tileUrl ? String(opts.tileUrl) : joinPath(baseUrl, opts.tilePath);
    const explicitToken = typeof opts.token === 'string' ? opts.token.trim() : '';
    const autoToken = !explicitToken;
    const skewMs = Math.max(0, Number(opts.refreshSkewMs) || 0);
    const cooldownMs = Math.max(1000, Number(opts.refreshCooldownMs) || 30000);
    const center = Array.isArray(opts.center) && opts.center.length >= 2 ? [Number(opts.center[0]), Number(opts.center[1])] : null;
    const zoom = opts.zoom != null ? Number(opts.zoom) : null;
    const minZoom = opts.minZoom != null ? Number(opts.minZoom) : null;
    const maxZoom = opts.maxZoom != null ? Number(opts.maxZoom) : null;
    const fallbackTemplate = opts.fallbackTileUrl
      ? withToken(String(opts.fallbackTileUrl), opts.fallbackToken || '')
      : opts.fallbackUrl
        ? withToken(String(opts.fallbackUrl).replace(/\/+$/, '') + '/tile/{z}/{y}/{x}', opts.fallbackToken || '')
        : offlineTileUrl(opts.background);
    const poiInputs = Array.isArray(opts.poi) ? opts.poi.slice() : (opts.poi ? [opts.poi] : []);

    container.style.position = container.style.position || 'relative';
    let inner = null, token = explicitToken, expiresAt = 0;
    let destroyed = false, refreshTimer = null, refreshPromise = null, lastAttemptAt = 0;
    let tileErrWindow = 0, tileErrReset = null, bootStatus = null, fallbackBadge = null;
    let mode = 'nanning', fallbackReason = '';
    let pendingOps = [];
    let resolveReady;
    const ready = new Promise(resolve => { resolveReady = resolve; });

    function clearRefreshTimer() {
      if (refreshTimer) { clearTimeout(refreshTimer); refreshTimer = null; }
    }
    function scheduleTimer(fn, delay) {
      clearRefreshTimer();
      const wait = Math.max(1000, Math.min(Number(delay) || 0, 0x7fffffff));
      refreshTimer = setTimeout(() => { refreshTimer = null; fn(); }, wait);
    }
    function fallbackMessage() {
      return String(opts.fallbackNotice || DEFAULTS.fallbackNotice) + (fallbackReason ? '（' + fallbackReason + '）' : '');
    }
    function showFallbackBadge() {
      if (fallbackBadge) { fallbackBadge.textContent = fallbackMessage(); return; }
      fallbackBadge = document.createElement('div');
      fallbackBadge.style.cssText = 'position:absolute;left:12px;bottom:46px;z-index:1000;padding:4px 10px;border-radius:8px;font:12px/1.5 system-ui,"Microsoft YaHei",sans-serif;color:#ffe6b3;background:rgba(8,16,32,.82);border:1px solid rgba(255,190,90,.45);pointer-events:none;max-width:80%';
      fallbackBadge.textContent = fallbackMessage();
      container.appendChild(fallbackBadge);
    }
    function removeFallbackBadge() {
      if (fallbackBadge) { fallbackBadge.remove(); fallbackBadge = null; }
    }
    function notifyFallback() {
      if (typeof opts.onFallback !== 'function') return;
      try { opts.onFallback({ reason: fallbackReason, mode, tileUrl: fallbackTemplate, token }); }
      catch (_) { /* 宿主回调异常不影响底图展示 */ }
    }
    function applyNanningUrl() {
      if (!inner) return;
      if (typeof inner.setTileUrl === 'function') inner.setTileUrl(withToken(tileTemplate, token));
      if (typeof inner.setAttribution === 'function') inner.setAttribution(opts.attribution);
    }
    function applyFallbackUrl() {
      if (!inner) return;
      if (typeof inner.setTileUrl === 'function') inner.setTileUrl(fallbackTemplate);
      if (typeof inner.setAttribution === 'function') inner.setAttribution(opts.fallbackAttribution);
      if (typeof inner.setStatus === 'function') inner.setStatus(fallbackMessage(), true);
    }
    function setFallbackState(reason) {
      if (destroyed || mode === 'fallback') return;
      mode = 'fallback';
      fallbackReason = String(reason || '');
      clearRefreshTimer();
      tileErrWindow = 0;
      if (tileErrReset) { clearTimeout(tileErrReset); tileErrReset = null; }
      applyFallbackUrl();
      showFallbackBadge();
      notifyFallback();
    }
    function restoreNanning() {
      if (destroyed) return;
      mode = 'nanning';
      fallbackReason = '';
      removeFallbackBadge();
      applyNanningUrl();
      if (inner && typeof inner.setStatus === 'function') inner.setStatus('', false);
      if (autoToken) scheduleRefresh();
    }
    function scheduleRefresh() {
      clearRefreshTimer();
      if (destroyed || !autoToken || !expiresAt || mode !== 'nanning') return;
      scheduleTimer(() => { refreshToken('schedule'); }, expiresAt - Date.now() - skewMs);
    }
    // 令牌续期：过期前定时 / 瓦片连续报错 / 手动调用。并发去重；瓦片报错且令牌未变化时降级。
    function refreshToken(reason) {
      if (destroyed) return Promise.resolve(false);
      if (!autoToken) {
        if (reason === 'manual' && mode === 'fallback') { restoreNanning(); return Promise.resolve(true); }
        return Promise.resolve(false);
      }
      if (refreshPromise) return refreshPromise;
      const now = Date.now();
      const wait = lastAttemptAt + cooldownMs - now;
      if (reason !== 'manual' && wait > 0) {
        if (reason === 'tile-error') setFallbackState('瓦片加载失败');
        else scheduleTimer(() => { refreshToken('schedule'); }, wait);
        return Promise.resolve(false);
      }
      const previous = token;
      lastAttemptAt = now;
      clearRefreshTimer();
      refreshPromise = requestToken(tokenUrl, opts.tokenTimeout, true, skewMs).then(entry => {
        if (destroyed) return false;
        const changed = entry.token !== previous;
        token = entry.token;
        expiresAt = entry.expiresAt || 0;
        if (mode === 'fallback') restoreNanning();
        else applyNanningUrl();
        if (reason === 'tile-error' && !changed) {
          setFallbackState('瓦片加载失败');
          return false;
        }
        scheduleRefresh();
        return true;
      }).catch(err => {
        if (destroyed) return false;
        if (reason === 'tile-error') {
          setFallbackState('令牌刷新失败：' + errorMessage(err));
          return false;
        }
        if (mode === 'nanning' && inner && typeof inner.setStatus === 'function') {
          inner.setStatus('地图令牌刷新失败（' + errorMessage(err) + '），稍后重试', true);
        }
        if (mode === 'nanning') scheduleTimer(() => { refreshToken('schedule'); }, cooldownMs);
        return false;
      }).finally(() => { refreshPromise = null; });
      return refreshPromise;
    }
    function onTileError() {
      if (destroyed || mode !== 'nanning') return;
      tileErrWindow++;
      if (tileErrReset) clearTimeout(tileErrReset);
      tileErrReset = setTimeout(() => { tileErrWindow = 0; tileErrReset = null; }, 10000);
      if (tileErrWindow >= 3) {
        tileErrWindow = 0;
        if (autoToken) refreshToken('tile-error');
        else setFallbackState('瓦片加载失败');
      }
    }
    function attachTileWatcher(instance) {
      const layer = instance.tileLayer || (instance.map && instance.map._layers && Object.values(instance.map._layers).find(l => l && typeof l.on === 'function'));
      if (layer && typeof layer.on === 'function') layer.on('tileerror', onTileError);
    }
    function invoke(fn) {
      if (inner) return fn(inner);
      if (!destroyed) pendingOps.push(fn);
      return undefined;
    }
    function removeBootStatus() {
      if (bootStatus) { bootStatus.remove(); bootStatus = null; }
    }
    function build() {
      if (destroyed || inner) return;
      const degraded = mode === 'fallback';
      inner = UI.tileMap(container, {
        tileUrl: degraded ? fallbackTemplate : withToken(tileTemplate, token),
        crs: resolveCrs(opts.crs, L),
        center: center,
        zoom: zoom,
        minZoom: minZoom,
        maxZoom: maxZoom,
        attribution: degraded ? opts.fallbackAttribution : opts.attribution,
        convert: opts.convert,
        poi: poiInputs,
        search: opts.search,
        onSelect: opts.onSelect,
        background: opts.background,
        fitExtent: false
      });
      attachTileWatcher(inner);
      if (degraded && typeof inner.setStatus === 'function') inner.setStatus(fallbackMessage(), true);
      const ops = pendingOps; pendingOps = [];
      for (const fn of ops) { try { fn(inner); } catch (_) { /* 队列中的陈旧调用不拖垮建图 */ } }
      resolveReady(inner);
    }

    if (explicitToken) {
      build();
    } else {
      const cached = tokenCache.get(tokenUrl);
      if (isFresh(cached, skewMs)) {
        token = cached.token;
        expiresAt = cached.expiresAt || 0;
        lastAttemptAt = 0;
        build();
        scheduleRefresh();
      } else {
        // 首次建图先取令牌（带超时）；界面给出临时提示，失败也照常建图（降级默认瓦片），不整组件抛错
        bootStatus = document.createElement('div');
        bootStatus.style.cssText = 'position:absolute;left:12px;bottom:12px;z-index:1000;padding:6px 12px;border-radius:8px;font:12px/1.5 system-ui,"Microsoft YaHei",sans-serif;color:#cfe3ff;background:rgba(8,16,32,.82);border:1px solid rgba(120,170,255,.3);pointer-events:none';
        bootStatus.textContent = '正在获取南宁市局地图令牌…';
        container.appendChild(bootStatus);
        requestToken(tokenUrl, opts.tokenTimeout, false, skewMs).then(entry => {
          if (destroyed) return;
          removeBootStatus();
          token = entry.token;
          expiresAt = entry.expiresAt || 0;
          lastAttemptAt = 0;
          build();
          scheduleRefresh();
        }).catch(err => {
          if (destroyed) return;
          removeBootStatus();
          const stale = tokenCache.get(tokenUrl);
          const fallbackToken = stale && stale.token ? stale.token : '';
          if (fallbackToken) {
            // 有旧令牌：仍先按南宁底图建图，瓦片失败再降级
            token = fallbackToken;
            expiresAt = stale.expiresAt || 0;
            lastAttemptAt = 0;
            build();
            if (inner && typeof inner.setStatus === 'function') {
              inner.setStatus('地图令牌获取失败（' + errorMessage(err) + '），暂用缓存令牌', true);
            }
            scheduleRefresh();
          } else {
            token = '';
            expiresAt = 0;
            lastAttemptAt = 0;
            mode = 'fallback';
            fallbackReason = '令牌获取失败：' + errorMessage(err);
            build();
            showFallbackBadge();
            notifyFallback();
          }
        });
      }
    }

    return {
      ready,
      // 与 tileMap 一致：map 为底层 Leaflet 实例；tileMap 为内部 tileMap 实例（pois / convert 等）
      get map() { return inner ? inner.map : null; },
      get tileMap() { return inner; },
      get tileLayer() { return inner ? inner.tileLayer : null; },
      get pois() { return inner ? inner.pois : []; },
      get convert() { return inner ? inner.convert : (UI.tileMap && UI.tileMap.convert); },
      get token() { return token; },
      get expiresAt() { return expiresAt; },
      get tileUrl() { return mode === 'fallback' ? fallbackTemplate : withToken(tileTemplate, token); },
      get mode() { return mode; },
      get degraded() { return mode === 'fallback'; },
      get fallbackReason() { return fallbackReason; },
      setCenter(lon, lat, zoomLevel) { return invoke(m => m.setCenter(lon, lat, zoomLevel)); },
      zoomIn() { return invoke(m => m.zoomIn()); },
      zoomOut() { return invoke(m => m.zoomOut()); },
      addPoi(input) {
        if (Array.isArray(input)) poiInputs.push(...input);
        else if (input) poiInputs.push(input);
        return invoke(m => m.addPoi(input));
      },
      select(p) { return invoke(m => m.select(p)); },
      selectByName(name) { return invoke(m => m.selectByName(name)); },
      resize() { return invoke(m => m.resize()); },
      refreshToken() { return refreshToken('manual'); },
      // 降级后手动恢复南宁底图（成功才切回；失败保持降级）
      retryNanning() { return refreshToken('manual'); },
      destroy() {
        if (destroyed) return;
        destroyed = true;
        clearRefreshTimer();
        if (tileErrReset) { clearTimeout(tileErrReset); tileErrReset = null; }
        removeBootStatus();
        removeFallbackBadge();
        pendingOps = [];
        if (inner) { try { inner.destroy(); } catch (_) { /* ignore */ } inner = null; }
        resolveReady(null);
      }
    };
  };

  UI.nanningMap.defaults = Object.freeze(Object.assign({}, DEFAULTS));
  UI.nanningMap.parseTokenResponse = parseTokenResponse;
  UI.nanningMap.decodeJwtExpiry = decodeJwtExpiry;
  UI.nanningMap.withToken = withToken;
  UI.nanningMap.offlineTileUrl = offlineTileUrl;
  UI.nanningMap.clearTokenCache = function () { tokenCache.clear(); };
})(window.CockpitUI = window.CockpitUI || {});
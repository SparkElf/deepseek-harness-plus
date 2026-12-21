# Fused Reference Examples (`examples/`)

English | [中文](README.zh.md)

**13 self-contained single-file 2D/3D digital-twin cockpit examples**, fused for offline + host-contract compliance by `scripts/fuse-examples.mjs`. They span General presets (`G1`–`G5`), Policing/Emergency presets (`P1`–`P4`), and the all-in-one flagship.

Every file is **vendor-inlined** (three/echarts/echarts-gl/chart.js/deck.gl/lucide from `../vendor/`, Tailwind Play precompiled or dropped, Google Fonts removed, bundled GeoJSON inline, online upgrade paths disabled) — **zero public CDN, zero external resource tag, opens offline in a browser**. Each carries the DataOps cockpit contract markers (`artifact-app`/`artifact-app-theme` meta, `data-slot="charts"`, guarded `artifactApp.ready()`) so it is publishable to the host without rework. Demo copy is neutralized to 万相 (D4); geographic district labels are boundary truth (450100/450000, attributed). Run `python3 ../scripts/audit_cockpit.py examples/*.html` — all PASS.

The hosted variant (DataOps injects ECharts/runtime) is generated with `--hosted`; the 8 team default templates registered in DataOps use it. P1–P4 policing styles are opt-in skill modules (`../references/styles/policing/`); the examples below are neutral 万相 demo renderings of those styles.

## Flagship (P1–P4 live switcher + capability extensions)

| File | Styles | Highlights |
| :--- | :--- | :--- |
| `nanning_police_all_styles_flagship.html` | P1–P4 | 万相城市运行态势 3D 驾驶舱·全风格实战版：450100 南宁 12 区县真实 GeoJSON 内联；4 风格热切换 + 4 底图纹理切换；剧本巡航 Director Tour、24h 回放 Temporal Replay、1/3/5km 3D 战术封控圈、高清快照导出。 |

## General / cross-domain (G1–G5)

| File | Style | Highlights |
| :--- | :--- | :--- |
| `china_wind_energy_neo_chinese_ink_v1.html` | G1 neo-chinese-ink | 风力能源监控 3D 大屏：宣纸浅灰 + ECharts-GL 中国 3D 水墨山脉浮雕 + 水墨云雾（china 地图仅个人外网模式，团队默认不含）。 |
| `china_wind_energy_neo_chinese_ink_multistage.html` | G1 neo-chinese-ink | 风力能源多形态 3D：4 主舞台切换（风机孪生/全国态势/山地风场/巡检 AR）+ OKLCH 浅色水墨色板（china 地图仅个人外网）。 |
| `nanning_homicide_prevention_neo_chinese_ink.html` | G1 neo-chinese-ink | 万相城市安全防控态势：浅色水墨 + 靛青/朱砂印章 + 南宁 12 区县高程浮雕 + 无人机 AR 快反视图（G1 团队代表）。 |
| `nanning_police_gemini_aurora.html` | G2 gemini-aurora-dark | 万相·城市运行综合态势：深空黑曜石 #05070B + 钴蓝光场 + 磨砂极光雾/散景 + 4 层物理光场玻璃卡（G2 团队代表）。 |
| `tianshu_spacestation_gemini_aurora.html` | G2 gemini-aurora-dark | 天枢·Ω 深空离心环空间站 3D 数字孪生：离心环实体孪生 + 流星光束排行 + 舱外无人机 AR 巡检（非真实地图，参考用）。 |
| `nanning_wind_celadon_ink_relief.html` | G3 celadon-ink-relief-dark | 万相风电经营：深墨青 #0A1015 + 天青瓷 #78C8D0 + 程序化 FBM 青灰高程浮雕 + 南宁真实边界与风电场（G3 团队代表；Tailwind utility 预编译）。 |
| `sentinel_globe_dark.html` | G4 sentinel-globe-dark | Global security posture center: deep-navy canvas + cyan/magenta neon 3D Earth (Three.js textured globe, glowing arcs, travelling pulses), slim icon rail + search top bar, three-column cards with floating stat chips around the globe; clicking an alert 「处理」 opens an incident detail drawer. |
| `agent_city_charcoal.html` | G5 agent-city-charcoal | Agent City charcoal minimal console with an off-center layout: the 3D isometric agent city sits at the upper-right (Three.js orthographic scene with podium/roof/antenna details, glowing road ring and moving light dots), left metric-card rail and two bottom cards; light tab navigation. |

## Policing / emergency style references (P1–P4, opt-in)

All four use Three.js + bundled 450100 Nanning 12-district GeoJSON inline (offline). Neutral 万相 demo renderings; the policing style craft lives in `../references/styles/policing/`.

| File | Style | Positioning |
| :--- | :--- | :--- |
| `nanning_style1_daylight_tactical.html` | P1 daylight-tactical | 冰川蓝白棚拍舞台、素瓷 3D 区县块、浅色政务态（P1 团队代表，light 主题）。 |
| `nanning_style2_palantir_monochrome.html` | P2 palantir-monochrome | 深炭单色静音舞台、零霓虹噪声、仅异常/目标点亮（P2 团队代表）。 |
| `nanning_style3_tactical_blueprint.html` | P3 tactical-blueprint | 哑光钴蓝等高线推演、坐标网格地面、抛物线调度弧（P3 团队代表）。 |
| `nanning_style4_satellite_hud.html` | P4 satellite-ar-hud | 暗调卫星城市纹理覆真实 3D 几何、冰青发光边界、无人机光学遥测 HUD（P4 团队代表；离线程序化纹理，无外链瓦片）。 |

## 通用组件预览（components/）

除 13 个驾驶舱示例外，新增四个自包含组件预览页（依赖内联、离线可用）：

| 文件 | 内容 |
| :--- | :--- |
| `nanning_default_map_preview.html` | 默认底图组件 `CockpitUI.nanningMap`：内联 Leaflet + `tile-map.js` + `map-nanning.js`，默认接南宁市局矢量瓦片服务（EPSG:4490，令牌自动获取/续期）；运行时自动在内网直连 `http://71.30.82.91:8095` 与页面同源 `/maps` 边界代理间探测选择（`window.dshNative`/窄视口先边界代理，PC 先内网直连，选中记到 `sessionStorage`，左下角显示模式角标）。顶部服务基址留空即自动选择，填了则固定覆盖；显式令牌可跳过获取。两个候选都不可用或令牌/瓦片失败时才降级到默认瓦片底图，POI 图层与搜索独立保留；外网打开显示降级状态。 |
| `map_preview.html` | 顶部服务地址留空时默认走 `CockpitUI.nanningMap`（南宁市局默认底图，自动令牌/降级，POI 保留）；填 ArcGIS MapServer 地址才走四引擎地图门面 `CockpitUI.map`（选引擎 auto/MapLibre/Leaflet/esri/arcgis）。auto 有 WebGL2 走 MapLibre 否则 Leaflet。MapLibre/Leaflet/esri 内联离线；@arcgis/core 档需 http 托管（填 arcgisBase 托管地址，SDK 经 `scripts/provision-arcgis.mjs` 摆放，不随 npm 包分发）。演示 POI 为高德 GCJ-02 自动转 WGS84。 |
| `component_preview.html` | 粒子待机屏（Three.js+GLSL / Canvas 2D 双档可切）+ 唤醒后 3D 行政区地图（`CockpitUI.map3D`，保留）与 2D 南宁市局默认底图（`CockpitUI.nanningMap`，2D 按钮切换）。 |
| `tile_map_preview.html` | 顶部服务地址留空时默认走 `CockpitUI.nanningMap`（南宁市局默认底图，自动令牌/降级，POI 保留）；填 ArcGIS 地址走纯 Leaflet `CockpitUI.tileMap` + POI 搜索/拾取/导出 GeoJSON。 |

## 默认底图与 2D/3D 双地图

- 10 份含地理地图的风格示例（旗舰、P1–P4、G1–G3、南宁 3D 系列与风电系列）保留原有 3D 地图主舞台，右下角新增「2D 底图（南宁）」入口：点击后用 `CockpitUI.nanningMap` 展示 2D 南宁市局默认底图（Leaflet + `tile-map.js` + `map-nanning.js` 已内联），normal 情况下绝不降级；仅当两个候选（内网直连 / 同源 `/maps` 边界代理）都不可达 / 令牌拉不到 / 瓦片连续失败时才降级到默认瓦片底图（离线网格或 `fallbackTileUrl`/`fallbackUrl`），POI 图层独立保留、照常显示可点可搜索。
- `component_preview.html` 的 2D 按钮使用 `CockpitUI.nanningMap`，3D 按钮保留 `CockpitUI.map3D`，同时具备 3D 地图与 2D 南宁底图。
- 所有 2D 底图默认组件规范见 `../components/map-nanning.md`。

## 粒子待机集成（全部驾驶舱示例）

11 个驾驶舱平台示例均内联 `components/particle-standby.js`（G4/G5 两页为风格预览，不含粒子待机）：页头「粒子待机」按钮手动进入，5 分钟无操作自动进入；待机时宿主渲染循环暂停、唤醒恢复；有 WebGL2 走 Three.js+GLSL，无则 Canvas 2D 兜底。详见 `../references/particle-standby.md`。

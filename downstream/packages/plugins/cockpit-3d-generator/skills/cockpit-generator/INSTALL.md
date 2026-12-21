# 如何导入与融合 `cockpit-generator` 技能包 (`INSTALL.md`)

> **给执行安装的 Agent 的强制指令**：请先判断当前使用场景，**严禁在进入内网或真实业务仓库时无脑原样解压展开**。

## 场景一：外网快速原型开发（开箱即用）
如果用户仅在**外网环境**下生成独立单文件 HTML 原型或演示大屏：
1. 将本压缩包完整解压至 Agent 技能目录（保留 `SKILL.md`、`references/`、`assets/`、`examples/`、`scripts/`、`components/`、`vendor/`、`icon.svg`）。
2. 直接按 `SKILL.md` 的 Step 1–4 流程执行即可，内置离线 `assets/geojson/` 与 `vendor/`（Three.js/Leaflet/MapLibre/esri-leaflet/proj4）可直接运行。
3. 通用驾驶舱 UI 组件位于 `components/`：默认底图（`map-nanning.md`，南宁市局矢量瓦片服务，`CockpitUI.nanningMap`）、四引擎地图门面（`map.md`，MapLibre/Leaflet/esri-leaflet/@arcgis/core）、2D/3D 行政区地图（`maps.md`）、纯 Leaflet ArcGIS 瓦片底图（`tile-map.md`）、粒子待机屏（`references/particle-standby.md`）。自包含预览：`examples/nanning_default_map_preview.html`、`examples/map_preview.html`、`examples/component_preview.html`、`examples/tile_map_preview.html`。
4. **@arcgis/core 托管档**：完整 SDK（~154MB）不随 npm 包分发；用 `scripts/provision-arcgis.mjs --out <托管目录>` 下载摆放到内网静态服务器，地图组件经 `arcgisBase` 托管地址 http 加载。MapLibre/Leaflet/esri 三档内联离线，无需托管。

## 场景二：内网离线部署 / 接入真实业务系统（必须先融合，禁止原样展开）
如果用户计划在**内网离线环境**使用、**接入真实数据**或**融入现有业务工程**：
1. **立即完整阅读** `references/install-and-intranet-fusion.md`。
2. 在完成安装前，必须主动扫描宿主仓库并向用户核对以下 **5 项内网约束**：
   - **接真实数据规范**：REST/GraphQL/WebSocket/SSE 接口协议、鉴权/国密规范、统一返回结构、行政区划/业务字典及坐标系（CGCS2000/WGS84/GCJ-02）。
   - **应用联动规范**：门户 `iframe` `postMessage` / 微前端（`qiankun`/`MicroApp`）生命周期、SSO 透传、与 110 接处警/视频监控（GB28181/WebRTC）/业务系统的下钻跳转协议。
   - **内网离线依赖托管**：彻底清除公网 CDN（Tailwind Play CDN、cdnjs、jsdelivr、阿里云 DataV 等），核查内网私有 npm（Nexus/Verdaccio）、内网静态镜像或本地 `vendor/` 打包方案及离线字体/GeoJSON/内网瓦片源。
   - **内网驾驶舱 SDK 与代码规范**：核查是否已有内网驾驶舱基座 SDK、3D/GIS SDK、Vue/React/TS 框架、ESLint/Prettier 及设计 Token 规范，保留本技能的视觉与交互工艺，融合进宿主架构。
   - **落地融合配置**：在技能目录生成 `references/intranet-local-profile.md` 并在 `SKILL.md` 中绑定加载，确认零外网请求后再完成安装。

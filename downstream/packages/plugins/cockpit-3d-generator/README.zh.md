# @sparkelf/dsh-cockpit-3d-generator

[English](README.md) | 中文

DeepSeek Harness 的 2D/3D/2.5D 数字孪生驾驶舱技能包（驾驶舱生成）。一个 Cordis 插件承载一个 bundled 技能，随包版本一起分发视觉风格 references、离线 GeoJSON、vendor 内联自包含示例、工程审计与内网融合配置；技能中心「系统内置」组可见、可开关，内置技能不可上架/删除。挂载于个人版与团队版。

### 技能

| 技能 | 用途 | 随包资源 |
|---|---|---|
| `cockpit-generator` | 设计并生成单文件、可交互、100vh 的 2D/3D/2.5D 数字孪生驾驶舱大屏（HTML/Canvas/SVG/Three.js/ECharts），按场景分类风格（通用 G1–G5 + 警务 P1–P4）、离线 GeoJSON、可复用驾驶舱组件（默认南宁市局底图、2D/3D 地图、四引擎 ArcGIS 瓦片地图门面、粒子待机）、自适应密度，并内置内网/离线融合协议 | SKILL.md + INSTALL.md + 17 篇 references（舞台引擎、UI/图表、材质、素材管线、9 套风格预设、融合指南、intranet-local-profile）+ 4 份离线 GeoJSON + 13 份 vendor 内联示例 + 4 个组件预览页 + 审计脚本 + pinned vendor 字节 |

### 两种运行模式

- **外网原型（个人版）**：融合后的 `examples/` 自包含、离线可用——每个库都从 `vendor/` 内联，GeoJSON 内置，公网 CDN 与在线升级路径已清除。直接用浏览器打开即可，无需联网。
- **团队/内网**：`references/intranet-local-profile.md` 为强制前置加载。它记录已验证的 DataOps 宿主合同（REST `artifactApp.query`/`callApi`、单一 JWT 主体、iframe + postMessage 联动、vendor pin、GCJ-02 展示边界、登记面、deferred 缺口）。发布遵循 `artifact-app-authoring` 合同；非空间类指标报告页改用 `data-dashboard`。

### 依赖与离线披露

- 插件本体只依赖 Host 的 `skills` 服务（peer：`@deepseek-ai/cordis`、`@deepseek-ai/dsh-skill`），无浏览器半、无认证代码、运行期无网络请求。
- `vendor/` 存放预置时从 npmmirror 拉取的 pinned 库字节（`scripts/provision-vendor.mjs`），sha256 记录于 `vendor/manifest.json`：three@0.128.0（MIT）、echarts@5.5.0（Apache-2.0）、echarts-gl@2.0.9（MIT）、chart.js@4.4.1（MIT）、deck.gl@8.9.36（MIT）、lucide@0.460.0（ISC）。融合示例内联这些字节，渲染期不回源。
- `scripts/fuse-examples.mjs` 从上游参考 HTML 复现融合示例：内联 vendor、预编译 Tailwind（celadon）或去除 Play CDN、去 Google Fonts、禁用在线 GeoJSON 升级、演示文案中性化为万相、加驾驶舱宿主合同标记。`scripts/audit_cockpit.py` 校验零公网 CDN、零外链资源 tag、100vh 锁定及技能视觉/工程规则；11 份示例全 PASS。
- three 保留 r128 UMD 以保视觉保真（D3）；迁宿主 vendor pin 0.165.0 ESM 为独立 follow-up 任务。团队默认模板只用 450100/450000 边界并标来源；china/world GeoJSON 待审图号合规审查，暂不入团队默认（D5）。

### 归属

插件拥有技能登记（bundled provider，含技能中心详情面板读取的绝对 `SKILL.path`）与随包资源。上游技能内容为用户提供素材；vendor 库版权归各自作者（见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)）；所有打包适配（vendor 内联、融合、中性化、审计扩展、中文 i18n、测试）均在该文件披露。

### 已知限制与延后工作

- 权威业务坐标系（WGS84/GCJ-02/CGCS2000）、GB28181/视频下钻协议仍 deferred（D8）；南宁市局矢量瓦片服务已封装为默认底图（`components/map-nanning.js`，公安网内网 `71.30.82.91:8095` 或页面同源 `/maps` 边界代理，运行时按环境 + 可达性探测自动选择并记到 `sessionStorage`，本机不可达未实测），其他内网瓦片源按需覆盖 `baseUrl`/`tileUrl`。
- three r128 → 宿主 pin 0.165.0 ESM 迁移为独立 follow-up（视觉重调隔离）。
- china/world GeoJSON 待审图号合规审查后方可入团队默认。
- 登记测试（`tests/skill.spec.ts`）导入 Host 载体入口，需已构建的 workspace lib（CI 构建），与 frontend-dev 载体套件一致；`tests/resources.spec.ts` 只读包文件，干净检出即可运行。